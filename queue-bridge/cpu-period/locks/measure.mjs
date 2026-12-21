import { Worker, Queue } from "bullmq";
import Redis from "ioredis";
import { Worker as Thread } from "node:worker_threads";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import {
  allocate,
  parseAllocationOutput,
  inputDigest,
  sha256,
} from "./jobs/allocation.mjs";
import { allocate as cooperative } from "./jobs/cooperative.mjs";
import { syntheticPlan } from "./sim/synthetic.mjs";
const input = (seed) => ({
  v: 1,
  operationKey: "qb-v1-" + String(seed).padStart(48, "0"),
  ...syntheticPlan({
    seed,
    skus: 1000,
    weeks: 31,
    warehouses: 12,
    passes: 17000,
  }),
});
import { createMonitor } from "./index.mjs";
const [mode, seed, q] = process.argv.slice(2);
assert(["direct", "yield", "thread"].includes(mode));
assert.equal(
  readFileSync("/sys/fs/cgroup/cpu.max", "utf8").trim(),
  q + " 100000",
);
const data = input(+seed),
  digest = inputDigest(data),
  key = "receipt:" + data.operationKey;
const trace = [],
  errors = [],
  received = [];
const connection = new Redis({
  host: "127.0.0.1",
  port: 6379,
  maxRetriesPerRequest: null,
});
assert.equal(await connection.dbsize(), 0);
const queue = new Queue("plans", { connection });
const watcher = new Thread(new URL("./observer.mjs", import.meta.url));
assert.equal((await once(watcher, "message"))[0], "ready");
const monitor = createMonitor();
const start = performance.now(),
  clock = () => Math.round(performance.now() - start);
let computes = 0,
  writes = 0;
const worker = new Worker(
  "plans",
  async (job) => {
    const details = { at: clock() };
    received.push(details);
    assert.equal(job.id, "snapshot");
    assert.equal(inputDigest(job.data), digest);
    let bytes = await connection.getBuffer(key);
    details.reused = bytes !== null;
    if (bytes === null) {
      computes++;
      let result;
      if (mode === "thread") {
        const t = new Thread(new URL("./compute.mjs", import.meta.url), {
          workerData: job.data,
        });
        try {
          [result] = await once(t, "message");
        } finally {
          await t.terminate();
        }
      } else if (mode === "yield") result = await cooperative(job.data);
      else result = allocate(job.data);
      details.done = clock();
      const raw = JSON.stringify(result);
      parseAllocationOutput(result, {
        operationKey: data.operationKey,
        input: data,
      });
      // Observe a lost lock at the write. This temporary, immutable result
      // must never be treated as authorization to publish a revision.
      const [[e, ttl], [err, saved]] = await connection
        .multi()
        .pttl("bull:plans:snapshot:lock")
        .set(key, raw, "NX")
        .exec();
      assert(!e && !err);
      details.ttl = ttl;
      details.stored = clock();
      if (saved === "OK") writes++;
      bytes = await connection.getBuffer(key);
      assert.equal(bytes.toString(), raw);
    }
    const out = JSON.parse(bytes);
    parseAllocationOutput(out, {
      operationKey: data.operationKey,
      input: data,
    });
    assert.equal(out.inputDigest, digest);
    details.reply = clock();
    return sha256(bytes.toString());
  },
  { autorun: false, connection },
);
const settings = [
  "lockDuration",
  "lockRenewTime",
  "stalledInterval",
  "concurrency",
  "maxStalledCount",
].map((k) => worker.opts[k]);
assert.deepEqual(settings, [30000, 15000, 30000, 1, 1]);
monitor.attach(worker);
worker.on("error", (e) =>
  errors.push([
    clock(),
    /missing lock/i.test(e.message)
      ? "missing"
      : /renew lock/i.test(e.message)
        ? "renew"
        : "other",
  ]),
);
const done = new Promise((resolve) => {
  for (const name of [
    "active",
    "completed",
    "failed",
    "stalled",
    "lockRenewalFailed",
    "locksRenewed",
  ])
    worker.on(name, () => {
      trace.push([clock(), name]);
      if (["completed", "failed"].includes(name)) resolve(name);
    });
});
const job = await queue.add("allocate", data, { jobId: "snapshot" });
const running = worker.run();
const outcome = await done;
const end = clock();
await wait(380);
const report = monitor.stop();
const answer = once(watcher, "message");
watcher.postMessage("stop");
const [samples] = await answer;
await worker.close();
await running;
const final = await queue.getJob(job.id),
  state = await final.getState(),
  saved = await connection.getBuffer(key);
await queue.close();
await connection.quit();
const output = {
  mode,
  seed: +seed,
  q: +q,
  digest,
  settings,
  trace,
  errors,
  received,
  end,
  outcome,
  computes,
  writes,
  report,
  samples,
  state,
  returnValue: final.returnvalue,
  sha: saved ? sha256(saved.toString()) : null,
};
console.log(JSON.stringify(output));
