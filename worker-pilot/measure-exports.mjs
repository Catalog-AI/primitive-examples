// Measure six exports. With --compare, also run two isolated queues.
// Report the ideal shared queue, the same split as the real workers, and the measured split.
//
// The model assumes one FIFO feeding two slots, so a free slot takes the next job.
// Split lanes fix each job's queue up front, so they can become imbalanced.
// The model also reuses solo service times, which change under contention.
import { deepStrictEqual } from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { buildExport } from '../examples/first-export/worker.mjs';
import { parseTrace, replay } from './replay.mjs';
import { createWindow } from './observe.mjs';

const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== '--compare')) {
  throw Error('Use node worker-pilot/measure-exports.mjs [--compare]');
}

const deadlineMs = 200;
const worker = fileURLToPath(new URL('../examples/first-export/worker.mjs', import.meta.url));
const execFileAsync = promisify(execFile);
const toMs = (elapsed) => Math.max(1, Math.ceil(elapsed));

// Expected records are computed here, before any timer starts.
const jobs = Array.from({ length: 6 }, (_, i) => {
  const id = `r${i + 1}`;
  const month = `2026-0${i + 1}`;
  const { csv } = buildExport(month);
  const sha256 = createHash('sha256').update(csv).digest('hex');
  return { id, month, status: 'succeeded', rows: 100_000, bytes: Buffer.byteLength(csv), sha256 };
});

async function runWorker(cwd, ...args) {
  const options = { cwd, env: {}, timeout: 30_000, killSignal: 'SIGKILL' };
  const { stdout } = await execFileAsync(process.execPath, [worker, ...args], options);
  return JSON.parse(stdout);
}

async function stage(dir, lane) {
  await mkdir(dir);
  for (const { id, month } of lane) {
    deepStrictEqual(await runWorker(dir, 'request', id, month), { id, month, status: 'pending' });
  }
  return { dir, lane };
}

// One job at a time. finishMs is measured from the shared batch origin.
async function drain({ dir, lane }, origin, arrivals) {
  const results = [];
  for (const expected of lane) {
    const next = () => runWorker(dir, 'work-next');
    const record = arrivals ? await arrivals[results.length].run(next) : await next();
    const end = performance.now();
    deepStrictEqual(record, expected);
    results.push({ record, finishMs: toMs(end - origin) });
  }
  return results;
}

async function compare(root) {
  const single = await stage(join(root, 'single'), jobs);
  // Mark all six arrivals after staging. Waiting for earlier reports is excluded.
  const batch = createWindow();
  const arrivals = jobs.map(() => batch.arrive());
  const first = await drain(single, performance.now(), arrivals);
  const trace = batch.csv();
  if (args.length === 0) return trace;

  // In both comparisons all six jobs are eligible at the instant the batch opens.
  const rows = parseTrace(trace).map(([, ms]) => [0, ms]);
  const model = replay(rows, { slots: 2, deadlineMs });
  const lanesByIndex = [0, 1].map(parity => {
    const select = (_, i) => i % 2 === parity;
    return { jobs: jobs.filter(select), estimate: replay(rows.filter(select), { slots: 1, deadlineMs }) };
  });
  const even = await stage(join(root, 'split-0'), lanesByIndex[0].jobs);
  const odd = await stage(join(root, 'split-1'), lanesByIndex[1].jobs);

  // Let both lanes settle so no child is still running when cleanup starts.
  const origin = performance.now();
  const lanes = await Promise.allSettled([drain(even, origin), drain(odd, origin)]);
  const failed = lanes.find((lane) => lane.status === 'rejected');
  if (failed) throw failed.reason;
  const split = lanes.flatMap((lane) => lane.value);

  const byId = new Map(split.map((job) => [job.record.id, job.record]));
  for (const { record } of first) deepStrictEqual(byId.get(record.id), record);

  const [a, b] = lanesByIndex.map(lane => lane.estimate);
  return JSON.stringify({
    deadlineMs, rows, singleLastMs: first.at(-1).finishMs,
    replayLastMs: model.lastFinishMs, replayLate: model.late,
    partitionLastMs: Math.max(a.lastFinishMs, b.lastFinishMs), partitionLate: a.late + b.late,
    splitLastMs: Math.max(...split.map((job) => job.finishMs)),
    splitLate: split.filter((job) => job.finishMs > deadlineMs).length,
    outputsMatched: byId.size,
  }) + '\n';
}

const root = await mkdtemp(join(tmpdir(), 'two-queues-')); // Private to this user.
let output;
try { output = await compare(root); } finally { await rm(root, { recursive: true, force: true }); }
process.stdout.write(output); // Reached only if every check and cleanup succeeded.
