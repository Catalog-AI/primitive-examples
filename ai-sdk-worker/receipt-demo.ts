// See an approved job survive a restart, with and without the provider's reply.
// Run node receipt-demo.ts after installing the locked dependencies.
//
// Real: SQLite, the AI SDK approval steps and the Primitive Jobs client.
// Scripted: the model, the person's decision and every HTTP reply.
// "Restart" closes and reopens the database file. It does not end this process.
import { AssertionError } from 'node:assert';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { mock } from 'node:test';
import { Jobs } from '@primitivesystemsdev/sdk';
import { input, output, propose, target } from './approval-fixture.ts';
import { inventoryRequest, prepareOnce } from './inventory-tools.ts';

const baseUrl = 'http://127.0.0.1:4310';
const receipt = {
  job: 'inventory',
  versionId: target.inventoryVersion,
  id: 'run_' + 'a'.repeat(32),
};

// The fake provider. It replaces fetch, so no request leaves this process.
// It records each POST first, because a lost reply does not mean a lost job.
const posts: { url: string; key: string | null; body: unknown }[] = [];
let loseReply = false;
mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
  if (init.method === 'POST') {
    posts.push({
      url,
      key: new Headers(init.headers).get('idempotency-key'),
      body: JSON.parse(String(init.body)),
    });
    if (loseReply) throw new Error('reply lost');
    return Response.json({ ...receipt, status: 'queued' });
  }
  if (init.method !== 'GET' || url !== `${baseUrl}/v1/runs/${receipt.id}`)
    throw new Error('unexpected request');
  return Response.json({ ...receipt, status: 'succeeded', output });
});

const dir = mkdtempSync(join(tmpdir(), 'receipt-demo-'));
const path = join(dir, 'requests.db');
let db = new DatabaseSync(path);

// Each caller builds its own client and loads the saved request from SQLite.
function open(id: string, owner = 'owner') {
  const jobs = new Jobs({ baseUrl, apiKey: 'synthetic', retries: 0 });
  return inventoryRequest(db, jobs, owner, id, () => target);
}

function say(text: string) {
  console.log(`  ${text}`);
}

function checkOnePost(id: string) {
  assert.deepEqual(
    posts,
    [{ url: `${baseUrl}/v1/jobs/inventory/runs`, key: id, body: { input } }],
    'Expected exactly one POST, with the approved input and saved request ID.',
  );
}

// Save the request, let the scripted model propose it, then approve it once.
async function approve(expected: 'accepted' | 'submission_unknown') {
  posts.length = 0;
  // The browser saves this once per action, before asking the server for an ID.
  const actionId = crypto.randomUUID();
  const id = prepareOnce(db, 'owner', target, input, actionId);
  // Suppose the browser never received the response to preparation.
  db.close();
  db = new DatabaseSync(path);
  assert.equal(prepareOnce(db, 'owner', target, input, actionId), id);
  say('The browser repeats the saved action. One request, still awaiting approval.');
  const resume = await propose(open(id));
  assert.equal(posts.length, 0, 'Expected no POST before approval.');
  say(`The assistant asks to run seed ${input.seed}, stock ${input.stock}, trials ${input.trials}. POSTs: ${posts.length}`);

  const reply = await resume(true, id);
  assert.match(reply, new RegExp(expected), `Expected ${expected} after approval.`);
  checkOnePost(id);
  say(`The person approves once. State: ${expected}. POSTs: ${posts.length}`);
  return { id, actionId, resume };
}

function reopen(id: string) {
  db.close();
  db = new DatabaseSync(path);
  say('Closed and reopened SQLite.');
  assert.throws(
    () => open(id, 'someone-else'),
    /unavailable/,
    'Expected another owner to be refused.',
  );
  say('Another user cannot open the request.');
}

try {
  console.log('Approved job demo. Everything is offline and the replies are scripted.');

  console.log('\n1. The app saved a receipt');
  const saved = await approve('accepted');
  reopen(saved.id);
  // status() takes no model. It uses the saved receipt to look up the run.
  const finished = await open(saved.id).status();
  assert.deepEqual(
    finished,
    { state: 'succeeded', result: output },
    'Expected the finished result from the saved receipt.',
  );
  checkOnePost(saved.id);
  say(`The owner checks status, with no model. State: ${finished.state}. POSTs: ${posts.length}`);
  say(`Sample result: ${output.stockouts} stockouts in ${output.trials} trials.`);

  console.log('\n2. The provider got the request and the reply was lost');
  loseReply = true;
  const lost = await approve('submission_unknown');
  reopen(lost.id);
  // Retrying the original action cannot reset an uncertain submission.
  assert.equal(prepareOnce(db, 'owner', target, input, lost.actionId), lost.id);
  // Same saved chat and approval, with a request rebuilt from the reopened file.
  const replay = await lost.resume(true, lost.id, open(lost.id));
  assert.match(replay, /submission_unknown/, 'Expected the replay to stay unknown.');
  const unknown = await open(lost.id).status();
  assert.deepEqual(
    unknown,
    { state: 'submission_unknown' },
    'Expected the saved state to stay unknown.',
  );
  checkOnePost(lost.id);
  say(`The same approval is replayed. State: ${unknown.state}. POSTs: ${posts.length}`);
  say('The job may have started, so the app will not send it again.');
  say('Check the saved request with the provider before deciding what to do.');

  console.log('\nAll checks passed.');
} catch (error) {
  // Print only the short messages above. Other errors may contain saved IDs.
  const reason =
    error instanceof AssertionError && !error.generatedMessage
      ? error.message
      : 'Something unexpected happened. Run npm test to investigate.';
  console.error(`\nDemo stopped: ${reason}`);
  process.exitCode = 1;
} finally {
  mock.restoreAll();
  if (db.isOpen) db.close();
  rmSync(dir, { recursive: true, force: true });
}
