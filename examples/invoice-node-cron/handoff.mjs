// Disposable local demo. The child task exits on purpose after both saves.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTask } from 'node-cron';

const root = join(process.cwd(), 'billing-demo');
try {
  mkdirSync(root, { mode: 0o700 });
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.error('billing-demo already exists. No new requests sent. Check the original demo.');
  process.exit(1);
}

const installer = fileURLToPath(
  import.meta.resolve('@primitivesystemsdev/first-worker/examples/first-worker.mjs')
);
execFileSync(process.execPath, [installer, '--init', '--example'], {
  cwd: root, timeout: 5000
});
const entry = join(root, 'invoice-worker', 'submit.mjs');
copyFileSync(new URL('submit.mjs.fixture', import.meta.url), entry);

// Only manual invocations enqueue work. Keep a deadline even with the exit fix.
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
    assert.equal(call.reason.message, exitError.message);
  }
} finally {
  await task.destroy();
  unlinkSync(entry);
}

console.log('Both execute() calls rejected on daemon exit 42. Was either invoice saved?');
console.log('From billing-demo/invoice-worker, check each ID using the original input.');
console.log('node first-job/worker.mjs confirm october < sample.json');
console.log('node first-job/worker.mjs confirm november < sample.json');
