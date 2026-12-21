// Internal child used by compare.mjs. Disposable Redis on loopback only.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Worker as Thread } from "node:worker_threads";
import { Queue, Worker } from "bullmq";
import { Piscina } from "piscina";
import { snapshot } from "./memory.mjs";
import { requests, shapes, modes, idleTimeout } from "./fixtures.mjs";

const [, , mode, shape] = process.argv;
assert(modes.includes(mode) && Object.hasOwn(shapes, shape));
const connection = {
  host: "127.0.0.1", port: 6379, password: process.env.REDIS_PASSWORD,
  retryStrategy: () => null,
};
delete process.env.REDIS_PASSWORD;
assert(connection.password, "Set REDIS_PASSWORD for the disposable fixture");

function fresh({ data }) {
  return new Promise((resolve, reject) => {
    const thread = new Thread(new URL("./once.mjs", import.meta.url), {
      workerData: { data }, env: {},
    });
    let result;
    thread.once("message", (message) => { result = message; });
    thread.once("error", reject);
    thread.once("exit", (code) => {
      if (code === 0 && result) resolve(result);
      else reject(Error("One-shot thread exited without a usable result"));
    });
  });
}

const task = new URL("./allocation-task.mjs", import.meta.url);
let pool;
function pooled({ data }) {
  // First active job pays for construction. Claim one job and await it.
  pool ??= new Piscina({
    filename: fileURLToPath(task), env: {},
    minThreads: mode === "elastic" ? 0 : 1, maxThreads: 1, idleTimeout,
    concurrentTasksPerWorker: 1, maxQueue: 1,
  });
  return pool.run({ data });
}

const now = () => Number(process.hrtime.bigint()) / 1e6;
const ms = (n) => Math.round(n * 1000) / 1000;
const phases = requests(shape);
const queueName = "allocation-" + randomUUID();
const fatal = (label) => () => {
  console.error(mode, shape, label);
  process.exit(1);
};
const setup = now();
const queue = new Queue(queueName, { connection });
queue.on("error", fatal("queue error"));
const processor = { fresh, sandbox: task, child: task, piscina: pooled, elastic: pooled }[mode];
const worker = new Worker(queueName, processor, {
  connection, concurrency: 1, useWorkerThreads: mode === "sandbox",
  workerThreadsOptions: { env: {} }, workerForkOptions: { env: {} },
});
worker.on("error", fatal("worker error"));
worker.on("failed", fatal("job failed"));
worker.on("stalled", fatal("job stalled"));
const active = new Map();
const completed = new Map();
worker.on("active", (job) => active.set(job.id, now()));
let finish;
worker.on("completed", (job, result) => {
  completed.set(job.id, { end: now(), result });
  finish();
});

await Promise.all([queue.waitUntilReady(), worker.waitUntilReady()]);
const setupMs = ms(now() - setup);
const series = [];
let previousEnd, childPid;
for (const { phase, jobs } of phases) {
  if (phase === "brief") await sleep(100);
  if (phase === "idle") await sleep(1300);
  // Outside the timer. The idle snapshot precedes the next enqueue.
  const memory = snapshot(childPid);
  const done = Promise.withResolvers();
  let outstanding = jobs.length;
  finish = () => { if (--outstanding === 0) done.resolve(); };
  const before = process.cpuUsage();
  const start = now();
  let tick = start, ticks = 0, maxLag = 0;
  const timer = setInterval(() => {
    const time = now();
    maxLag = Math.max(maxLag, time - tick - 5);
    tick = time;
    ticks++;
  }, 5);
  const submitted = queue.addBulk(jobs);
  await done.promise;
  const cpu = process.cpuUsage(before);
  clearInterval(timer);
  const end = completed.get(jobs.at(-1).opts.jobId).end;
  maxLag = Math.max(maxLag, end - tick - 5);
  await submitted;
  if (mode === "child") childPid = completed.get(jobs[0].opts.jobId).result.pid;
  series.push({
    memory,
    phase, gapMs: previousEnd === undefined ? null : ms(start - previousEnd),
    // Includes consumer threads, excludes Redis and any separate child process.
    consumerCpuMs: ms((cpu.user + cpu.system) / 1000),
    spanMs: ms(end - start), ticks, maxLagMs: ms(maxLag),
    rows: jobs.map(({ opts: { jobId } }) => {
      const { result, end } = completed.get(jobId);
      const claimed = active.get(jobId);
      assert(start <= claimed && claimed <= result.start && result.start <= end);
      return {
        jobId, threadId: result.threadId, pid: result.pid, instance: result.instance,
        activeMs: ms(claimed - start), dispatchMs: ms(result.start - claimed),
        startMs: ms(result.start - start), computeMs: ms(result.computeMs),
        threadCpuMs: ms(result.threadCpuMs), endMs: ms(end - start),
      };
    }),
  });
  previousEnd = end;
}

await worker.close();
await pool?.close();
// Read the persisted returns only after all timers have stopped.
const outputs = {};
for (const [id, { result }] of completed) {
  const saved = await queue.getJob(id);
  assert.deepEqual(saved.returnvalue.output, result.output);
  outputs[id] = result.output;
}
await queue.obliterate();
await queue.close();
console.log(JSON.stringify({ mode, shape, setupMs, series, outputs }));
