import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('confirm both saved invoices after the scheduler stops replying', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'cron-invoices-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const demo = fileURLToPath(new URL('handoff.mjs', import.meta.url));
  const run = () => execFileSync(process.execPath, [demo], {
    cwd: root, encoding: 'utf8', timeout: 20000, stdio: 'pipe'
  });
  assert.match(run(), /Both execute\(\) calls rejected on daemon exit 42/);
  assert.throws(run, (error) =>
    error.status === 1 && error.stderr.includes('No new requests sent')
  );
  const cwd = join(root, 'billing-demo', 'invoice-worker');

  // Each command starts a fresh process. The queue on disk survives them all.
  const worker = (args, input = '') => JSON.parse(execFileSync(
    process.execPath, ['first-job/worker.mjs', ...args],
    { cwd, input, encoding: 'utf8', timeout: 5000 }
  ));
  const ids = ['october', 'november'];
  const input = readFileSync(join(cwd, 'sample.json'));
  assert.deepEqual(worker(['pending']), { ids, more: false });

  // Confirm compares the original bytes without saving or running anything.
  for (const id of ids) {
    assert.deepEqual(worker(['confirm', id], input), { id, status: 'pending' });
  }

  // Add one cent to the last amount. A conflict exits with code 0, so check status.
  const changed = input.toString().replace(/\d+(?=\D*$)/, (cents) => String(Number(cents) + 1));
  assert.equal(worker(['confirm', 'october'], changed).status, 'conflict');
  assert.equal(worker(['confirm', 'october'], input).status, 'pending');
  assert.deepEqual(worker(['pending']), { ids, more: false });

  for (const id of ids) {
    const receipt = worker(['work-next', '--id', id]);
    assert.equal(receipt.id, id);
    assert.equal(receipt.status, 'succeeded');
    assert.equal(worker(['confirm', id], input).status, 'succeeded');
    assert.deepEqual(worker(['result', id]), { count: 3, total: 250 });
  }
  assert.deepEqual(worker(['summary']), { pending: 0, completed: 2 });
  t.diagnostic('Both calls rejected on daemon exit 42. Confirm matched both saved requests.');
  t.diagnostic('A changed amount returned conflict. The saved October request still matched.');
  t.diagnostic('October and November each total 250. No pending jobs remain.');
});
