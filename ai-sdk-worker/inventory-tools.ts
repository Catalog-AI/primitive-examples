import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Jobs } from '@primitivesystemsdev/sdk';
import { tool } from 'ai';
import { z } from 'zod';

const parameters = z.strictObject({
  seed: z.int().min(1).max(2147483646),
  stock: z.int().min(0).max(10000),
  trials: z.int().min(1).max(1000000),
});

// Once per user action, before the first model turn. Save this ID with the chat.
export function prepare(db: DatabaseSync, owner: string, input: unknown) {
  if (!owner) throw new Error('Sign in first');
  const payload = JSON.stringify(parameters.parse(input));
  const id = randomUUID();
  db.exec(`CREATE TABLE IF NOT EXISTS inventory_requests (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, payload TEXT NOT NULL,
    attempted INTEGER NOT NULL DEFAULT 0, run_id TEXT UNIQUE
  )`);
  db.prepare(
    'INSERT INTO inventory_requests (id, owner, payload) VALUES (?, ?, ?)',
  ).run(id, owner, payload);
  return id;
}

// Bind these values on the server. Never expose them as model arguments.
export function inventoryRequest(
  db: DatabaseSync,
  jobs: Jobs,
  owner: string,
  id: string,
) {
  function read() {
    const row = db
      .prepare('SELECT * FROM inventory_requests WHERE id = ? AND owner = ?')
      .get(id, owner);
    if (!row) throw new Error('Request unavailable');
    return row;
  }

  const input = parameters.parse(JSON.parse(String(read().payload)));

  async function status() {
    const row = read();
    if (!row.run_id)
      return { state: row.attempted ? 'submission_unknown' : 'not_sent' };
    try {
      const run = await jobs.runs.get(String(row.run_id));
      if (run.id !== row.run_id || run.job !== 'inventory')
        return { state: 'read_error' };
      if (run.status !== 'succeeded') {
        const states = [
          'queued',
          'starting',
          'running',
          'retry_wait',
          'cancel_requested',
          'cancelled',
          'failed',
          'timed_out',
        ];
        return {
          state: states.includes(run.status) ? run.status : 'read_error',
        };
      }
      const result = z
        .strictObject({
          trials: z.literal(input.trials),
          stockouts: z.int().min(0).max(input.trials),
          totalShortfall: z
            .int()
            .min(0)
            .max(600 * input.trials),
        })
        .refine(
          (r) =>
            r.totalShortfall >= r.stockouts &&
            r.totalShortfall <= r.stockouts * Math.max(0, 600 - input.stock),
        )
        .safeParse(run.output);
      return result.success
        ? { state: 'succeeded', result: result.data }
        : { state: 'result_unavailable' };
    } catch {
      return { state: 'read_error' };
    }
  }

  function settings(confirmedRequestId?: string) {
    const tools = {
      submitInventory: tool({
        description:
          'Submit this one saved simulation after human approval. May consume credit.',
        inputSchema: parameters,
        execute: async (proposal) => {
          if (
            confirmedRequestId !== id ||
            JSON.stringify(parameters.parse(proposal)) !== read().payload
          )
            return { state: 'approval_required' };
          // Autocommit before the POST. A duplicate continuation cannot submit again.
          const claim = db
            .prepare(
              `UPDATE inventory_requests SET attempted = 1
            WHERE id = ? AND owner = ? AND attempted = 0`,
            )
            .run(id, owner);
          if (!claim.changes) return status();
          try {
            const receipt = await jobs.runs.create('inventory', {
              input,
              idempotencyKey: id,
            });
            if (
              !/^run_[a-f0-9]{32}$/.test(receipt.id) ||
              receipt.job !== 'inventory'
            )
              return { state: 'submission_unknown' };
            db.prepare(
              'UPDATE inventory_requests SET run_id = ? WHERE id = ? AND owner = ?',
            ).run(receipt.id, id, owner);
            return { state: 'accepted' };
          } catch {
            // The service may already have accepted the request. Never invent a new key.
            return { state: 'submission_unknown' };
          }
        },
      }),
      inventoryStatus: tool({
        description:
          'Check only this saved inventory request. Does not launch work.',
        inputSchema: z.strictObject({}),
        execute: status,
      }),
    };
    return {
      tools,
      toolApproval: { submitInventory: 'user-approval' as const },
    };
  }
  return { input: { ...input }, settings, status };
}
