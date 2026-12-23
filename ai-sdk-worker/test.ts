import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { Jobs } from '@primitivesystemsdev/sdk';
import { generateText, type ModelMessage } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { inventoryRequest, prepare, type Target } from './inventory-tools.ts';

const target: Target = {
  project: 'demo',
  environment: 'production',
  inventoryVersion: 'version-1',
  budgetRevision: 'budget-1',
};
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

// First turn. The returned function resumes the saved chat, optionally with a
// reconstructed request, and returns the prompt containing the tool result.
async function propose(
  request: ReturnType<typeof inventoryRequest>,
  args = input,
) {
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
  const saved = JSON.stringify([...messages, ...result.response.messages]);
  return async (approved: boolean, confirmedId?: string, resumed = request) => {
    const model = turn();
    await generateText({
      model,
      ...resumed.settings(confirmedId),
      messages: [
        ...(JSON.parse(saved) as ModelMessage[]),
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
    return JSON.stringify(model.doGenerateCalls[0].prompt);
  };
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
  const receipt = { job: 'inventory', versionId: target.inventoryVersion, id: 'run_' + 'a'.repeat(32) };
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

  const open = (id: string, owner = 'owner') =>
    inventoryRequest(db, jobs, owner, id, () => target);

  const id = prepare(db, 'owner', target, input);
  assert.throws(() => open(id, 'other'), /unavailable/);
  assert.throws(() =>
    prepare(db, 'owner', target, { ...input, trials: 1000001 }),
  );
  const resume = await propose(open(id));
  assert.equal(submissions.length, 0);
  await resume(false, id);
  await resume(true);
  await (
    await propose(open(id), { ...input, stock: 301 })
  )(true, id);
  assert.equal(submissions.length, 0);
  await Promise.all([resume(true, id), resume(true, id)]);
  assert.deepEqual(submissions, [id]);

  db.close();
  db = new DatabaseSync(path);
  const request = open(id);
  assert.deepEqual(await request.status(), { state: 'running' });
  run.versionId = 'different-version';
  assert.deepEqual(await request.status(), { state: 'version_mismatch' });
  run.versionId = target.inventoryVersion;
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
  const lost = prepare(db, 'owner', target, input);
  const retry = await propose(open(lost));
  await retry(true, lost);
  await retry(true, lost);
  assert.deepEqual(await open(lost).status(), {
    state: 'submission_unknown',
  });
  assert.deepEqual(submissions, [id, lost]);
});

test('approval only submits to the target it was prepared for', async (t) => {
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
  const submissions: string[] = [];
  const receipt = { job: 'inventory', versionId: target.inventoryVersion, id: 'run_' + 'b'.repeat(32) };
  t.mock.method(globalThis, 'fetch', async (_: string, init: RequestInit) => {
    if (init.method === 'POST') {
      submissions.push(new Headers(init.headers).get('idempotency-key')!);
      return Response.json({ ...receipt, status: 'queued' });
    }
    return Response.json({ ...receipt, status: 'running', output: null });
  });

  let current = target;
  const open = (id: string) =>
    inventoryRequest(db, jobs, 'owner', id, () => current);
  function restart() {
    db.close();
    db = new DatabaseSync(path);
  }

  const invalid: unknown[] = [
    undefined,
    { ...target, environment: '' },
    { ...target, inventoryVersion: 'v'.repeat(101) },
    { ...target, apiKey: 'synthetic' },
  ];
  for (const value of invalid)
    assert.throws(() => prepare(db, 'owner', value as Target, input));

  // A new version or budget: both the old closure and a restarted app refuse.
  for (const change of [
    { inventoryVersion: 'version-2' },
    { budgetRevision: 'budget-2' },
  ]) {
    current = target;
    const id = prepare(db, 'owner', current, input);
    const resume = await propose(open(id));
    current = { ...target, ...change };
    assert.match(await resume(true, id), /approval_stale/);
    restart();
    assert.match(await resume(true, id, open(id)), /approval_stale/);
    assert.deepEqual(await open(id).status(), { state: 'not_sent' });
  }

  // Another project or environment cannot even read the request.
  for (const change of [{ project: 'other' }, { environment: 'staging' }]) {
    current = target;
    const id = prepare(db, 'owner', current, input);
    const pending = open(id);
    const resume = await propose(pending);
    current = { ...target, ...change };
    await resume(true, id);
    await assert.rejects(pending.status(), /unavailable/);
    restart();
    assert.throws(() => open(id), /unavailable/);
    current = target;
    assert.deepEqual(await open(id).status(), { state: 'not_sent' });
  }
  assert.deepEqual(submissions, []);

  // An unchanged target still submits after a restart.
  const id = prepare(db, 'owner', current, input);
  const resume = await propose(open(id));
  restart();
  assert.match(await resume(true, id, open(id)), /accepted/);
  assert.deepEqual(submissions, [id]);

  // Once submitted, status survives a later version and budget.
  current = {
    ...target,
    inventoryVersion: 'version-2',
    budgetRevision: 'budget-2',
  };
  restart();
  assert.deepEqual(await open(id).status(), { state: 'running' });
  assert.match(await resume(true, id, open(id)), /running/);
  assert.deepEqual(submissions, [id]);
  // The provider switched deployments just after our local approval check.
  current = target;
  const raced = prepare(db, 'owner', current, input);
  const submit = await propose(open(raced));
  receipt.id = 'run_' + 'c'.repeat(32);
  receipt.versionId = 'different-version';
  assert.match(await submit(true, raced), /version_mismatch/);
  receipt.versionId = target.inventoryVersion; // A later read cannot undo this refusal.
  restart();
  assert.deepEqual(await open(raced).status(), { state: 'version_mismatch' });
  assert.match(await submit(true, raced, open(raced)), /version_mismatch/);
  assert.deepEqual(submissions, [id, raced]);

  current = { ...current, environment: 'staging' };
  assert.throws(() => open(id), /unavailable/);
});

test('unbound legacy approvals fail closed', (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const jobs = new Jobs({
    baseUrl: 'http://127.0.0.1:4310',
    apiKey: 'synthetic',
    retries: 0,
  });
  db.exec(`CREATE TABLE inventory_requests (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, payload TEXT NOT NULL,
    attempted INTEGER NOT NULL DEFAULT 0, run_id TEXT UNIQUE
  )`);
  db.prepare(
    'INSERT INTO inventory_requests (id, owner, payload) VALUES (?, ?, ?)',
  ).run('legacy', 'owner', JSON.stringify(input));
  const open = (id: string) =>
    inventoryRequest(db, jobs, 'owner', id, () => target);
  assert.throws(() => open('legacy'), /unavailable/);
  // New requests still work beside the untouched old table.
  assert.deepEqual(open(prepare(db, 'owner', target, input)).input, input);
  assert.throws(() => open('legacy'), /unavailable/);
});

test('a caller cannot roll back the claim after sending the POST', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const jobs = new Jobs({
    baseUrl: 'http://127.0.0.1:4310',
    apiKey: 'synthetic',
    retries: 0,
  });
  const id = prepare(db, 'owner', target, input);
  const request = inventoryRequest(db, jobs, 'owner', id, () => target);
  const resume = await propose(request);
  let posts = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    posts++;
    // Another caller starts a transaction while the receipt is in flight.
    db.exec('BEGIN');
    return Response.json({
      job: 'inventory', versionId: target.inventoryVersion, id: 'run_' + 'e'.repeat(32),
    });
  });
  db.exec('BEGIN');
  const blocked = await resume(true, id);
  db.exec('ROLLBACK');
  assert.equal(posts, 0);
  assert.match(blocked, /autocommit_required/);
  assert.deepEqual(await request.status(), { state: 'not_sent' });
  assert.match(await resume(true, id), /submission_unknown/);
  db.exec('ROLLBACK');
  await resume(true, id);
  assert.deepEqual(await request.status(), { state: 'submission_unknown' });
  assert.equal(posts, 1);
});

test('explicit rejection and lost receipts survive a restart without a new submission', async (t) => {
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
  const open = (id: string) => inventoryRequest(db, jobs, 'owner', id, () => target);
  const posts: string[] = [];
  let reply: () => Response;
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    posts.push(new Headers(init.headers).get('idempotency-key')!);
    return reply();
  });
  const rejection = () => Response.json({
    error: { code: 'LIMIT', message: 'private reason', outcome: 'rejected', retryable: true },
  }, { status: 429 });
  for (const [response, state] of [
    [rejection, 'submission_rejected'],
    [() => Response.json({ job: 'inventory' }), 'submission_unknown'],
    [() => Response.json({ error: { message: 'private reason' } }, { status: 503 }), 'submission_unknown'],
  ] as const) {
    reply = response;
    const id = prepare(db, 'owner', target, input);
    const resume = await propose(open(id));
    const first = await resume(true, id);
    assert.doesNotMatch(first, /private reason/);
    assert.match(first, new RegExp(state));
    db.close();
    db = new DatabaseSync(path);
    assert.deepEqual(await open(id).status(), { state });
    assert.match(await resume(true, id, open(id)), new RegExp(state));
    assert.equal(posts.filter((key) => key === id).length, 1);
  }
  assert.equal(posts.length, 3);

  // Deliberately opt into one internal HTTP retry to check the SDK 0.2.1
  // contract. The normal verifyTarget client always uses retries: 0.
  const retrying = new Jobs({
    baseUrl: 'http://127.0.0.1:4310',
    apiKey: 'synthetic',
    retries: 1,
  });
  const id = prepare(db, 'owner', target, input);
  const resume = await propose(inventoryRequest(db, retrying, 'owner', id, () => target));
  reply = () => {
    reply = rejection;
    throw new Error('first reply lost');
  };
  assert.match(await resume(true, id), /submission_unknown/);
  db.close();
  db = new DatabaseSync(path);
  assert.deepEqual(await open(id).status(), { state: 'submission_unknown' });
  assert.match(await resume(true, id, open(id)), /submission_unknown/);
  assert.deepEqual(posts.slice(3), [id, id]);
});
