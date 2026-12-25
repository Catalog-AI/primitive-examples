import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Jobs, JobsError } from '@primitivesystemsdev/sdk';
import { tool } from 'ai';
import { z } from 'zod';

const parameters = z.strictObject({
  seed: z.int().min(1).max(2147483646),
  stock: z.int().min(0).max(10000),
  trials: z.int().min(1).max(1000000),
});

// What the user approves, from server config. Stored as plain text: use labels,
// never API keys or values derived from them.
const label = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/);
const targetSchema = z.strictObject({
  project: label,
  environment: label,
  inventoryVersion: label,
  budgetRevision: label,
});
export type Target = z.infer<typeof targetSchema>;

// attempted stays nonzero after any submission. Existing 0/1 rows retain their meaning.
// 0 = unsent, 1 = claimed (with or without a receipt), 2 = explicitly rejected.
// Older unbound rows stay in inventory_requests and are never read or submitted.
function ensureTable(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS inventory_bound_requests (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL,
    project TEXT NOT NULL, environment TEXT NOT NULL,
    inventory_version TEXT NOT NULL, budget_revision TEXT NOT NULL,
    payload TEXT NOT NULL,
    attempted INTEGER NOT NULL DEFAULT 0, run_id TEXT UNIQUE,
    version_mismatch INTEGER NOT NULL DEFAULT 0
  )`);
}

// An opaque ID the server read from the AI SDK approval request.
const approvalToken = z.string().regex(/^[A-Za-z0-9._:-]{1,200}$/);
type Approval = 'pending' | 'approved' | 'denied';

// The human decision and the exact terms it covers. Consumption is recorded by
// inventory_bound_requests.attempted, not here.
function ensureApprovals(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS inventory_approvals (
    approval_id TEXT NOT NULL PRIMARY KEY, request_id TEXT NOT NULL UNIQUE,
    owner TEXT NOT NULL,
    project TEXT NOT NULL, environment TEXT NOT NULL,
    inventory_version TEXT NOT NULL, budget_revision TEXT NOT NULL,
    payload TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'pending'
      CHECK (state IN ('pending', 'approved', 'denied'))
  )`);
}

// Both tables use these columns. Bind values in this order.
const sameTerms = `owner = ? AND project = ? AND environment = ?
  AND inventory_version = ? AND budget_revision = ? AND payload = ?`;

// Once per user action, before the first model turn. Save this ID with the chat.
export function prepare(
  db: DatabaseSync,
  owner: string,
  target: Target,
  input: unknown,
) {
  if (!owner) throw new Error('Sign in first');
  const bound = targetSchema.parse(target);
  const payload = JSON.stringify(parameters.parse(input));
  const id = randomUUID();
  ensureTable(db);
  db.prepare(
    `INSERT INTO inventory_bound_requests
      (id, owner, project, environment, inventory_version, budget_revision, payload)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    owner,
    bound.project,
    bound.environment,
    bound.inventoryVersion,
    bound.budgetRevision,
    payload,
  );
  return id;
}

// Like prepare, but safe when the browser retries after losing the reply.
// The app creates actionId once per deliberate user action and resends it.
// A retry must match everything saved the first time. A used action ID never
// gets a second request, even if its saved request has since been removed.
export function prepareOnce(
  db: DatabaseSync,
  owner: string,
  target: Target,
  input: unknown,
  actionId: string,
) {
  if (!owner) throw new Error('Sign in first');
  const action = label.parse(actionId);
  const bound = targetSchema.parse(target);
  const parsed = parameters.parse(input);
  if (db.isTransaction) throw new Error('Autocommit required');
  // Lock before reading, so concurrent retries cannot both see an unused ID.
  db.exec('BEGIN IMMEDIATE');
  try {
    ensureTable(db);
    db.exec(`CREATE TABLE IF NOT EXISTS inventory_actions (
      owner TEXT NOT NULL, action_id TEXT NOT NULL,
      request_id TEXT NOT NULL UNIQUE,
      PRIMARY KEY (owner, action_id)
    )`);
    const used = db
      .prepare(
        `SELECT request_id FROM inventory_actions
          WHERE owner = ? AND action_id = ?`,
      )
      .get(owner, action);
    const id = used
      ? String(used.request_id)
      : prepare(db, owner, bound, parsed);
    if (used) {
      const same = db
        .prepare(
          `SELECT id FROM inventory_bound_requests
            WHERE id = ? AND owner = ? AND project = ? AND environment = ?
            AND inventory_version = ? AND budget_revision = ? AND payload = ?`,
        )
        .get(
          id,
          owner,
          bound.project,
          bound.environment,
          bound.inventoryVersion,
          bound.budgetRevision,
          JSON.stringify(parsed),
        );
      if (!same) throw new Error('Action already used');
    } else {
      db.prepare(
        `INSERT INTO inventory_actions (owner, action_id, request_id)
          VALUES (?, ?, ?)`,
      ).run(owner, action, id);
    }
    db.exec('COMMIT');
    return id;
  } catch (error) {
    // SQLite may already have rolled back, for example when the disk is full.
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

// Bind these values on the server. Never expose them as model arguments.
// currentTarget must return live server config, not a copy saved with the chat.
// It is called again on every read and approval, so an old closure sees changes.
export function inventoryRequest(
  db: DatabaseSync,
  jobs: Jobs,
  owner: string,
  id: string,
  currentTarget: () => Target,
) {
  ensureTable(db);

  // Version and budget are not checked here, so submitted runs stay readable.
  function read() {
    const { project, environment } = targetSchema.parse(currentTarget());
    const row = db
      .prepare(
        `SELECT * FROM inventory_bound_requests
          WHERE id = ? AND owner = ? AND project = ? AND environment = ?`,
      )
      .get(id, owner, project, environment);
    if (!row) throw new Error('Request unavailable');
    return row;
  }

  const input = parameters.parse(JSON.parse(String(read().payload)));
  const payload = JSON.stringify(input);

  // The request ID, then the sameTerms values.
  const termsFor = (now: Target) => [
    id,
    owner,
    now.project,
    now.environment,
    now.inventoryVersion,
    now.budgetRevision,
    payload,
  ];

  // Checks the request against the live target under a write lock, then passes
  // on the state saved for this exact approval ID and terms, if any.
  function withApproval(
    token: string,
    next: (saved: Approval | undefined, terms: string[]) => Approval,
  ): Approval {
    if (db.isTransaction) throw new Error('Autocommit required');
    db.exec('BEGIN IMMEDIATE');
    try {
      const terms = termsFor(targetSchema.parse(currentTarget()));
      ensureApprovals(db);
      const request = db
        .prepare(
          `SELECT attempted FROM inventory_bound_requests
            WHERE id = ? AND ${sameTerms}`,
        )
        .get(...terms);
      if (!request) throw new Error('Request unavailable');
      const saved = db
        .prepare(
          `SELECT state FROM inventory_approvals
            WHERE request_id = ? AND ${sameTerms} AND approval_id = ?`,
        )
        .get(...terms, token)?.state as Approval | undefined;
      // After an attempt, a final decision can be read back but nothing changes.
      if (request.attempted && (!saved || saved === 'pending'))
        throw new Error('Request already attempted');
      const state = next(saved, terms);
      db.exec('COMMIT');
      return state;
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  }

  // Record the AI SDK approval ID before showing the approval to the user.
  // From then on, only that ID with a recorded yes can submit this request.
  function offer(approvalId: string): Approval {
    const token = approvalToken.parse(approvalId);
    return withApproval(token, (saved, terms) => {
      if (saved) return saved;
      const added = db
        .prepare(
          `INSERT INTO inventory_approvals
            (request_id, owner, project, environment, inventory_version,
             budget_revision, payload, approval_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
        )
        .run(...terms, token);
      if (!added.changes) throw new Error('Approval conflict');
      return 'pending';
    });
  }

  // Record the signed-in owner's choice. This never submits the job.
  function decide(approvalId: string, approved: boolean): Approval {
    const token = approvalToken.parse(approvalId);
    const choice = z.boolean().parse(approved) ? 'approved' : 'denied';
    return withApproval(token, (saved) => {
      if (!saved) throw new Error('Approval unavailable');
      if (saved === choice) return saved;
      if (saved !== 'pending') throw new Error('Approval already decided');
      db.prepare(
        `UPDATE inventory_approvals SET state = ?
          WHERE approval_id = ? AND state = 'pending'`,
      ).run(choice, token);
      return choice;
    });
  }

  async function status() {
    const row = read();
    if (row.attempted === 2) return { state: 'submission_rejected' };
    if (row.version_mismatch) return { state: 'version_mismatch' };
    if (!row.run_id)
      return { state: row.attempted ? 'submission_unknown' : 'not_sent' };
    try {
      const run = await jobs.runs.get(String(row.run_id));
      if (run.id !== row.run_id || run.job !== 'inventory')
        return { state: 'read_error' };
      if (run.versionId !== row.inventory_version)
        return { state: 'version_mismatch' };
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

  // Both arguments come from trusted server state. Without approvalId, only a
  // request that was never offered can be submitted.
  function settings(confirmedRequestId?: string, approvalId?: string) {
    const approvalValues = approvalId === undefined ? [] : [approvalId];
    const permitted =
      approvalId === undefined
        ? `NOT EXISTS (SELECT 1 FROM inventory_approvals AS a
            WHERE a.request_id = r.id)`
        : `EXISTS (SELECT 1 FROM inventory_approvals AS a
            WHERE a.approval_id = ? AND a.state = 'approved'
            AND a.request_id = r.id AND a.owner = r.owner
            AND a.project = r.project AND a.environment = r.environment
            AND a.inventory_version = r.inventory_version
            AND a.budget_revision = r.budget_revision
            AND a.payload = r.payload)`;
    const tools = {
      submitInventory: tool({
        description:
          'Submit this one saved simulation after human approval. May consume credit.',
        inputSchema: parameters,
        execute: async (proposal) => {
          if (
            confirmedRequestId !== id ||
            JSON.stringify(parameters.parse(proposal)) !== payload ||
            (approvalId !== undefined &&
              !approvalToken.safeParse(approvalId).success)
          )
            return { state: 'approval_required' };
          // Commit the claim before the POST. A caller's rollback must never
          // make an in-flight request eligible again.
          const now = targetSchema.parse(currentTarget());
          if (db.isTransaction) return { state: 'autocommit_required' };
          ensureApprovals(db);
          const claim = db
            .prepare(
              `UPDATE inventory_bound_requests AS r SET attempted = 1
                WHERE id = ? AND ${sameTerms} AND attempted = 0
                AND ${permitted}`,
            )
            .run(...termsFor(now), ...approvalValues);
          if (!claim.changes) {
            // Read only to distinguish a missing approval from a stale target or a replay.
            const allowed = db
              .prepare(
                `SELECT 1 FROM inventory_bound_requests AS r
                  WHERE id = ? AND owner = ? AND ${permitted}`,
              )
              .get(id, owner, ...approvalValues);
            if (!allowed) return { state: 'approval_required' };
            return read().attempted ? status() : { state: 'approval_stale' };
          }
          try {
            let receipt;
            try {
              receipt = await jobs.runs.create('inventory', {
                input,
                idempotencyKey: id,
              });
            } catch (error) {
              // SDK 0.2.1 keeps an ambiguous earlier attempt unknown even if
              // its last HTTP attempt was rejected. Never act on retryable.
              if (
                error instanceof JobsError &&
                error.error.outcome === 'rejected' &&
                !db.isTransaction
              ) {
                const saved = db.prepare(
                  `UPDATE inventory_bound_requests SET attempted = 2
                   WHERE id = ? AND owner = ? AND attempted = 1 AND run_id IS NULL`,
                ).run(id, owner);
                if (saved.changes) return { state: 'submission_rejected' };
              }
              return { state: 'submission_unknown' };
            }
            if (
              db.isTransaction ||
              !/^run_[a-f0-9]{32}$/.test(receipt.id) ||
              receipt.job !== 'inventory'
            )
              return { state: 'submission_unknown' };
            // Save the receipt even if the target changed during the POST.
            const matches = receipt.versionId === now.inventoryVersion;
            const saved = db.prepare(
              `UPDATE inventory_bound_requests SET run_id = ?, version_mismatch = ?
               WHERE id = ? AND owner = ? AND attempted = 1 AND run_id IS NULL`,
            ).run(receipt.id, matches ? 0 : 1, id, owner);
            if (!saved.changes) return { state: 'submission_unknown' };
            return matches
              ? { state: 'accepted' }
              : { state: 'version_mismatch' };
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
  return { input: { ...input }, settings, status, offer, decide };
}
