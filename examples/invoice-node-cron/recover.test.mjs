import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createTask } from 'node-cron';

test('recover both saved invoices after the scheduler stops replying', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'cron-invoices-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const installer = fileURLToPath(
    import.meta.resolve('@primitivesystemsdev/first-worker/examples/first-worker.mjs')
  );
  execFileSync(process.execPath, [installer, '--init', '--example'], {
    cwd: root, timeout: 5000
  });
  const cwd = join(root, 'invoice-worker');
  const entry = join(cwd, 'submit.mjs');
  copyFileSync(new URL('submit.mjs.fixture', import.meta.url), entry);

  // Only the two manual calls enqueue work. Bound the wait for a missing reply.
  const errors = [];
  const task = createTask('0 0 1 1 *', entry, {
    executeTimeout: 5000,
    logger: { ...console, error: (error) => errors.push(error) }
  });
  let exitError;
  task.once('task:failed', ({ error }) => { exitError = error; });
  try {
    await task.start();
    const calls = await Promise.allSettled([task.execute(), task.execute()]);
    assert.match(exitError?.message, /daemon exited unexpectedly \(code 42,/);
    assert.deepEqual(errors, [exitError]);
    for (const call of calls) {
      assert.equal(call.status, 'rejected');
      assert.match(call.reason.message, /daemon exited unexpectedly|Execution timeout/);
    }
  } finally {
    await task.destroy();
  }

  // Each command starts a fresh process. The queue on disk survives them all.
  const worker = (args, input = '') => JSON.parse(execFileSync(
    process.execPath, ['first-job/worker.mjs', ...args],
    { cwd, input, encoding: 'utf8', timeout: 5000 }
  ));
  const ids = ['october', 'november'];
  const input = readFileSync(join(cwd, 'sample.json'));
  assert.deepEqual(worker(['pending']), { ids, more: false });
  for (const id of ids) {
    const receipt = worker(['request', id], input);
    assert.deepEqual(receipt, { id, status: 'pending' });
  }
  assert.deepEqual(worker(['pending']), { ids, more: false });
  for (const id of ids) {
    assert.equal(worker(['work-next', '--id', id]).status, 'succeeded');
    assert.deepEqual(worker(['result', id]), { count: 3, total: 250 });
  }
  assert.deepEqual(worker(['work-next']), { status: 'idle' });
  t.diagnostic('Daemon exited with code 42 as planned. Both retries reused the saved jobs.');
  t.diagnostic('October and November each total 250. No pending jobs remain.');
});
