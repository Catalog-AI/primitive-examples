// Each step runs in a fresh Node process. The server owns the database and
// approval messages. Both the user decision and provider are scripted.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { mock } from 'node:test';
import { Jobs } from '@primitivesystemsdev/sdk';
import { generateText, type ModelMessage } from 'ai';
import { input, target, turn } from './approval-fixture.ts';
import { inventoryRequest, prepareOnce } from './inventory-tools.ts';

const owner = 'sample-owner';
const origin = 'http://127.0.0.1:4310';
const steps = ['ask', 'approve', 'send', 'reopen'] as const;
type Step = (typeof steps)[number];

async function run(db: DatabaseSync, step: Step) {
  const jobs = new Jobs({ apiKey: 'synthetic', baseUrl: origin, retries: 0 });
  // The browser reuses the action ID saved before the first request.
  const id = prepareOnce(db, owner, target, input, 'forecast-1');
  const request = inventoryRequest(db, jobs, owner, id, () => target);
  // Log every attempt outside the app DB. Even a second POST with the
  // same idempotency key must fail the demo. No real network requests.
  mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    appendFileSync('provider.log', JSON.stringify({
      method: init.method, url, key: new Headers(init.headers).get('idempotency-key'),
      body: JSON.parse(String(init.body)),
    }) + '\n');
    throw new Error('Simulated lost reply');
  });

  if (step === 'ask') {
    const messages: ModelMessage[] = [{ role: 'user', content: 'Run the saved simulation' }];
    const result = await generateText({
      model: turn('submitInventory'), ...request.settings(), messages,
    });
    const approvals = result.content.filter(p => p.type === 'tool-approval-request');
    assert.equal(approvals.length, 1);
    const { approvalId, toolCall } = approvals[0];
    assert.equal(toolCall.toolName, 'submitInventory');
    assert.deepEqual(toolCall.input, request.input);
    // Persist the server transcript first. If interrupted, register this same
    // ID before displaying the decision. Never accept a client transcript.
    db.exec(`CREATE TABLE chats (
      owner TEXT NOT NULL, request_id TEXT PRIMARY KEY,
      approval_id TEXT NOT NULL, messages TEXT NOT NULL
    )`);
    db.prepare('INSERT INTO chats VALUES (?, ?, ?, ?)').run(
      owner, id, approvalId, JSON.stringify([...messages, ...result.response.messages]),
    );
    assert.equal(request.offer(approvalId), 'pending');
    assert.equal(existsSync('provider.log'), false);
    console.log('1. The app saves the proposal. No job has started.');
    return;
  }

  const row = db.prepare(
    'SELECT approval_id, messages FROM chats WHERE owner = ? AND request_id = ?',
  ).get(owner, id);
  assert.ok(row);
  const approvalId = String(row.approval_id);
  if (step === 'approve') {
    // In an app, verify a signed-in human response to the displayed terms.
    assert.equal(request.decide(approvalId, true), 'approved');
    assert.deepEqual(await request.status(), { state: 'not_sent' });
    assert.equal(existsSync('provider.log'), false);
    console.log('2. Approval saved. The app exits before sending anything.');
    return;
  }

  // Read back a decision from the database. Replaying the chat cannot change it.
  assert.equal(request.offer(approvalId), 'approved');
  const model = turn();
  await generateText({
    model,
    ...request.settings(id, approvalId),
    messages: [
      ...(JSON.parse(String(row.messages)) as ModelMessage[]),
      { role: 'tool', content: [{ type: 'tool-approval-response', approvalId, approved: true }] },
    ],
  });
  assert.match(JSON.stringify(model.doGenerateCalls[0].prompt), /submission_unknown/);
  assert.deepEqual(await request.status(), { state: 'submission_unknown' });
  const calls = readFileSync('provider.log', 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(calls, [{
    method: 'POST', url: origin + '/v1/jobs/inventory/runs', key: id, body: { input },
  }]);
  console.log(step === 'send'
    ? '3. The provider sees one submission. The app loses the reply.'
    : '4. The same approval returns submission_unknown. Still only one POST.');
}

if (process.send) {
  const step = process.argv[2] as Step;
  assert.ok(steps.includes(step));
  const db = new DatabaseSync('app.db');
  try {
    await run(db, step);
  } finally {
    db.close();
    mock.restoreAll();
  }
} else {
  const dir = mkdtempSync(join(tmpdir(), 'approved-job-'));
  try {
    for (const step of steps) {
      await new Promise<void>((resolve, reject) => {
        const child = fork(import.meta.filename, [step], { cwd: dir, execArgv: [] });
        child.once('error', reject);
        child.once('exit', code => code === 0 ? resolve() : reject(new Error(step + ' failed')));
      });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
