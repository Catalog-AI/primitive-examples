import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lstatSync } from 'node:fs';
import registerApp from './app.js';
import { readJobResult, readJobStatusChecked, requestJobChecked } from './first-job/client.mjs';
import { saveReport } from './report.js';

const FIRST = '11111111-1111-4111-8111-111111111111';
const SECOND = '22222222-2222-4222-8222-222222222222';
const UNSAVED = '33333333-3333-4333-8333-333333333333';
const created_at = '2026-01-01T00:00:00Z';
const first = { id: 101, created_at, closed_at: '2026-01-01T01:00:00Z' };
const second = { id: 101, created_at, closed_at: '2026-01-01T02:00:00Z' };

let closed;
registerApp({
  on(event, handler) {
    assert.equal(event, 'issues.closed');
    closed = handler;
  },
});
const deliver = (id, issue) =>
  closed({ id, payload: { issue: { ...issue, title: 'Synthetic title' } } });
const bytes = (issue) => Buffer.from(JSON.stringify(issue));

// Counts jobs only. It does not run the worker.
const summary = () =>
  JSON.parse(
    execFileSync(process.execPath, ['first-job/worker.mjs', 'summary'], {
      cwd: import.meta.dirname,
      timeout: 10000,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  );

async function save() {
  // This phase is for an unused trial directory. Never seed an existing queue.
  const file = new URL('./first-job/requests.sqlite', import.meta.url);
  assert.equal(lstatSync(file, { throwIfNoEntry: false }), undefined, 'Use a fresh directory for the trial.');

  // Two identical deliveries make one job. The saved bytes leave out the title.
  await deliver(FIRST, first);
  await deliver(FIRST, first);
  assert.deepEqual(summary(), { pending: 1, completed: 0 });
  assert.equal((await readJobStatusChecked(FIRST, bytes(first))).ok, true);

  // The same delivery ID with another issue or close time fails.
  await assert.rejects(deliver(FIRST, { ...first, id: 102 }), /conflict/);
  await assert.rejects(deliver(FIRST, second), /conflict/);

  for (const [id, issue] of [
    ['not-a-guid', first],
    [UNSAVED, { ...first, id: '101' }],
    [UNSAVED, { ...first, id: 0 }],
    [UNSAVED, { ...first, closed_at: null }],
    [UNSAVED, { ...first, closed_at: '2026-02-30T00:00:00Z' }],
    [UNSAVED, { ...first, closed_at: '2026-01-01T01:00:00+00:00' }],
    [UNSAVED, { ...first, closed_at: '2025-12-31T23:59:59Z' }],
  ]) {
    await assert.rejects(deliver(id, issue), TypeError);
  }

  // Drop the reply after a real save, or before any save.
  let requests = 0;
  const loseReply = (saveFirst) => ({
    async requestJobChecked(...args) {
      requests++;
      if (saveFirst) await requestJobChecked(...args);
      return { ok: false, outcome: 'unknown' };
    },
    readJobStatusChecked,
  });
  // A close after reopening has a new delivery ID.
  assert.equal((await saveReport(SECOND, second, loseReply(true))).status, 'pending');
  await assert.rejects(saveReport(FIRST, second, loseReply(true)), /conflict/);
  await assert.rejects(saveReport(UNSAVED, first, loseReply(false)), /unknown/);
  assert.equal(requests, 3); // One request per call.
  assert.deepEqual(summary(), { pending: 2, completed: 0 });

  console.log('Saved 2 jobs. Run both work-next commands, then node trial.js check.');
}

async function check() {
  const done = { pending: 0, completed: 2 };
  assert.deepEqual(summary(), done, 'Run both work-next commands first.');

  for (const [id, issue, age_seconds] of [
    [FIRST, first, 3600],
    [SECOND, second, 7200],
  ]) {
    await deliver(id, issue); // Redelivery after a restart.
    const status = await readJobStatusChecked(id, bytes(issue));
    assert.equal(status.ok && status.receipt.status, 'succeeded');
    assert.deepEqual(await readJobResult(status.receipt), {
      ok: true,
      value: { id: issue.id, age_seconds },
    });
  }
  await assert.rejects(deliver(FIRST, second), /conflict/);
  assert.deepEqual(summary(), done);

  console.log('Results are 3600 and 7200 seconds. Completed count is still 2.');
}

const [phase] = process.argv.slice(2);
if (process.argv.length === 3 && (phase === 'save' || phase === 'check')) {
  if (phase === 'save') await save();
  else await check();
} else {
  console.error('Usage: node trial.js save|check');
  process.exitCode = 1;
}
