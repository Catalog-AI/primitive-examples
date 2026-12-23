import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { Jobs } from '@primitivesystemsdev/sdk';
import { generateText, type ModelMessage } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { inventoryRequest, prepare } from './inventory-tools.ts';

const input = { seed: 41, stock: 300, trials: 100000 };
const output = { trials: 100000, stockouts: 49415, totalShortfall: 1319085 };

// Static protocol fixtures. The AI SDK does the actual approval and tool dispatch.
function turn(name?: string, args: object = input) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: name
        ? [
            {
              type: 'tool-call',
              toolCallId: 'call1',
              toolName: name,
              input: JSON.stringify(args),
            },
          ]
        : [{ type: 'text', text: 'Done' }],
      finishReason: { unified: name ? 'tool-calls' : 'stop', raw: undefined },
      usage: {
        inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 0, text: 0, reasoning: 0 },
      },
      warnings: [],
    }),
  });
}

test('approval, duplicate continuation, restart and lost receipt', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'inventory-'));
  const path = join(dir, 'requests.db');
  let db = new DatabaseSync(path);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const jobs = new Jobs({
    baseUrl: 'http://127.0.0.1:4310',
    apiKey: 'synthetic',
    retries: 0,
  });
  let reads = 0;
  let loseReply = false;
  const submissions: string[] = [];
  const receipt = { job: 'inventory', id: 'run_' + 'a'.repeat(32) };
  let run = { ...receipt, status: 'running', output: null as unknown };
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (
      url === 'http://127.0.0.1:4310/v1/jobs/inventory/runs' &&
      init.method === 'POST'
    ) {
      submissions.push(new Headers(init.headers).get('idempotency-key')!);
      assert.deepEqual(JSON.parse(String(init.body)), { input });
      if (loseReply) throw new Error('reply lost');
      return Response.json({ ...receipt, status: 'queued' });
    }
    assert.equal(url, 'http://127.0.0.1:4310/v1/runs/' + receipt.id);
    assert.equal(init.method, 'GET');
    reads++;
    return Response.json(run);
  });

  async function propose(id: string, args = input) {
    const request = inventoryRequest(db, jobs, 'owner', id);
    const messages: ModelMessage[] = [
      { role: 'user', content: 'Run the saved simulation' },
    ];
    const result = await generateText({
      model: turn('submitInventory', args),
      ...request.settings(),
      messages,
    });
    const approval = result.content.find(
      (p) => p.type === 'tool-approval-request',
    );
    assert.ok(approval);
    return (approved: boolean, confirmedId?: string) =>
      generateText({
        model: turn(),
        ...request.settings(confirmedId),
        messages: [
          ...messages,
          ...result.response.messages,
          {
            role: 'tool',
            content: [
              {
                type: 'tool-approval-response',
                approvalId: approval.approvalId,
                approved,
              },
            ],
          },
        ],
      });
  }

  const id = prepare(db, 'owner', input);
  assert.throws(() => inventoryRequest(db, jobs, 'other', id), /unavailable/);
  assert.throws(() => prepare(db, 'owner', { ...input, trials: 1000001 }));
  const resume = await propose(id);
  assert.equal(submissions.length, 0);
  await resume(false, id);
  await resume(true);
  await (
    await propose(id, { ...input, stock: 301 })
  )(true, id);
  assert.equal(submissions.length, 0);
  await Promise.all([resume(true, id), resume(true, id)]);
  assert.deepEqual(submissions, [id]);

  db.close();
  db = new DatabaseSync(path);
  const request = inventoryRequest(db, jobs, 'owner', id);
  assert.deepEqual(await request.status(), { state: 'running' });
  run.status = 'failed';
  assert.deepEqual(await request.status(), { state: 'failed' });
  run.status = 'succeeded';
  assert.deepEqual(await request.status(), { state: 'result_unavailable' });
  run.output = { ...output, stockouts: 0 };
  assert.deepEqual(await request.status(), { state: 'result_unavailable' });
  run.status = 'not_an_api_status';
  assert.deepEqual(await request.status(), { state: 'read_error' });
  run.status = 'succeeded';
  run.output = output;
  const read = await generateText({
    model: turn('inventoryStatus', {}),
    ...request.settings(),
    prompt: 'Is it ready?',
  });
  assert.deepEqual(read.toolResults[0].output, {
    state: 'succeeded',
    result: output,
  });
  assert.ok(reads >= 4);

  loseReply = true;
  const lost = prepare(db, 'owner', input);
  const retry = await propose(lost);
  await retry(true, lost);
  await retry(true, lost);
  assert.deepEqual(await inventoryRequest(db, jobs, 'owner', lost).status(), {
    state: 'submission_unknown',
  });
  assert.deepEqual(submissions, [id, lost]);
});
