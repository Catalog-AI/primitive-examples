// Disposable fixtures only. No external service or application database by default.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fork } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { Worker as Thread } from "node:worker_threads";
import { setTimeout as sleep } from "node:timers/promises";
import { Queue, QueueEvents, Worker, UnrecoverableError } from "bullmq";
import { Pool } from "pg";
import { startServices } from "./services.mjs";
import { createPlanBridge, operationKey } from "../src/bridge.mjs";
import { createPlanProcessor } from "../src/bullmq-worker.mjs";
import { createPostgresStore, membership } from "../src/stores/postgres.mjs";
import { primitiveTarget } from "../src/primitive.mjs";
import { syntheticPlan } from "../sim/synthetic.mjs";
import { allocate } from "../src/allocation.mjs";
import { planInput } from "../src/operation.mjs";

const option = process.argv.slice(2);
if (
  option.length > 1 ||
  (option.length === 1 &&
    !["--sandbox-local", "--compare-queues"].includes(option[0]))
)
  throw Error(
    "Usage: node integration/compare.mjs [--sandbox-local | --compare-queues]",
  );
const compareQueues = option[0] === "--compare-queues";
if (compareQueues && process.env.WORKER_DELAY === "1")
  throw Error("Unset WORKER_DELAY. One probe misses the plan processes.");
const createMonitor =
  process.env.WORKER_DELAY === "1"
    ? (await import("@primitivesystemsdev/worker-delay")).createMonitor
    : undefined;

async function localTarget() {
  const {
    JOBS_API_URL: baseUrl,
    JOBS_PROJECT_ID: projectId,
    JOBS_VERSION_ID: expectedVersionId,
    JOBS_API_KEY: apiKey,
  } = process.env;
  if (
    baseUrl !== "http://127.0.0.1:4310" ||
    !/^ver_[0-9a-f]{32}$/.test(expectedVersionId) ||
    !/^prj_[0-9a-f]{32}$/.test(projectId)
  )
    throw Error(
      "Use only a local development fixture with explicit project and deployed version IDs",
    );
  const target = primitiveTarget({
    apiKey,
    baseUrl,
    projectId,
    environment: "development",
    expectedVersionId,
    compare: false,
  });
  const me = await target.client.me();
  if (
    me.projectId !== projectId ||
    me.environment !== "development" ||
    me.backend !== "local-docker"
  )
    throw Error("Local development fixture required");
  const { items } = await target.client.jobs.list();
  if (
    !items.some(
      (job) =>
        job.name === "plan-allocation" &&
        job.activeVersionId === expectedVersionId,
    )
  )
    throw Error("Check the active plan-allocation version before benchmarking");
  return { ...target, pollDelayMs: 500, pollAttempts: 8 };
}
const hosted =
  option[0] === "--sandbox-local" ? await localTarget() : undefined;
delete process.env.JOBS_API_KEY;
const modes = compareQueues
  ? ["thread", "priority", "reserved", "dedicated"]
  : hosted
    ? ["inline", "thread", "hosted"]
    : ["inline", "thread"];
const { connection, database, cleanup } = await startServices();
const pool = new Pool(database);
const store = createPostgresStore(pool),
  authorize = membership(pool);

async function measure(mode, repeat, count) {
  const prioritize = mode === "priority";
  const processes = mode === "dedicated";
  const split = processes || mode === "reserved";
  const children = [];
  const setup = performance.now();
  const queueName = "sample-" + randomUUID();
  const noticeQueue = split ? queueName + "-notices" : queueName;
  const queue = new Queue(queueName, { connection }),
    events = new QueueEvents(queueName, { connection });
  const bridge = createPlanBridge({
    store,
    authorize,
    rollout: () => (compareQueues ? "thread" : mode),
    hosted,
  });
  const processPlan = createPlanProcessor({ UnrecoverableError, bridge });
  const notices = [];
  const worker = new Worker(
    noticeQueue,
    (job) => {
      if (job.name !== "notice") {
        assert.ok(!split, "Plan on the notice queue");
        return processPlan(job);
      }
      notices.push(Date.now() - job.data.at);
      if (prioritize) assert.equal(job.opts.priority, 1);
    },
    { connection, concurrency: split ? 1 : 4, lockDuration: 120_000 },
  );
  // Reserve the same one notice slot and three plan slots as the
  // separate processes, but in the original application with threads.
  const plans =
    mode === "reserved"
      ? new Worker(queueName, processPlan, {
          connection,
          concurrency: 3,
          lockDuration: 120_000,
        })
      : undefined;
  const monitor = createMonitor?.({
    lockDurationMs: worker.opts.lockDuration,
    lockRenewTimeMs: worker.opts.lockRenewTime,
    stalledIntervalMs: worker.opts.stalledInterval,
  });
  monitor?.attach(worker);
  let thread;
  try {
    // Keep four active slots. The process variant reserves one for notices and
    // runs one inline plan per process, even in the single-plan trials.
    const starting = Array.from({ length: processes ? 3 : 0 }, () => {
      const child = fork(new URL("./dedicated.mjs", import.meta.url), {
        env: {},
        execArgv: ["--max-old-space-size=256"],
      });
      children.push(child);
      const message = once(child, "message", {
        signal: AbortSignal.timeout(20_000),
      });
      child.send({ queueName, connection, database });
      return message;
    });
    const [rss] = await Promise.all([
      Promise.all(starting),
      queue.waitUntilReady(),
      events.waitUntilReady(),
      worker.waitUntilReady(),
      plans?.waitUntilReady(),
    ]);
    const readyMs = Math.round(performance.now() - setup);
    const items = [];
    for (let i = 0; i < count; i++) {
      const planId = queueName + "-" + i,
        actor = { tenantId: "demo", actorId: "planner", planId };
      const plan = syntheticPlan({
        skus: 500,
        weeks: 12,
        warehouses: 8,
        passes: 17000,
        seed: repeat * 10 + i,
      });
      const key = operationKey("demo", planId, 1);
      await pool.query("insert into plan_sources values ('demo',$1,1,$2)", [
        planId,
        plan,
      ]);
      items.push({ key, actor, input: planInput(key, plan) });
    }
    thread = new Thread(new URL("./notices.mjs", import.meta.url), {
      env: {},
      execArgv: [],
      workerData: { queue: noticeQueue, connection, prioritize },
    });
    const ready = once(thread, "message");
    assert.equal((await ready)[0], "ready");
    thread.postMessage("start");
    await once(thread, "message");
    await sleep(225);
    const t0 = performance.now();
    await Promise.all(
      items.map(async ({ actor }) => {
        const { jobId } = await bridge.requestPlan(actor, queue, {
          ...(prioritize ? { priority: 10 } : {}),
          attempts: 90,
          backoff: { type: "fixed", delay: 500 },
          removeOnComplete: false,
        });
        const job = await queue.getJob(jobId);
        if (prioritize) assert.equal(job.opts.priority, 10);
        const result = await job.waitUntilFinished(events, 360000);
        assert.equal(result.written, true);
        if (compareQueues)
          assert.equal(result.mode, processes ? "inline" : "thread");
      }),
    );
    const totalMs = Math.round(performance.now() - t0);
    await sleep(210);
    thread.postMessage("stop");
    const [sent] = await once(thread, "message");
    for (let i = 0; i < 120 && notices.length < sent; i++) await sleep(50);
    assert.ok(sent > 0);
    assert.equal(notices.length, sent);
    // Drain before the synchronous reference calculation blocks this process.
    if (monitor) await worker.close();
    const sample = monitor?.stop();
    for (const { key, input } of items) {
      const reports = await pool.query(
        "select output from allocation_reports where operation_key=$1",
        [key],
      );
      assert.equal(reports.rowCount, 1);
      assert.deepStrictEqual(reports.rows[0].output, allocate(input));
    }
    for (const child of children) assert.ok(child.connected);
    console.log(
      JSON.stringify({
        mode: mode === "hosted" ? "local-docker" : mode,
        repeat,
        count,
        totalMs,
        readyMs: compareQueues ? readyMs : undefined,
        childReadyRssMiB: processes
          ? Math.round(rss.reduce((sum, [bytes]) => sum + bytes, 0) / 2 ** 20)
          : undefined,
        notices: sent,
        slowestNoticeMs: Math.max(...notices),
        over100ms: compareQueues
          ? notices.filter((delay) => delay > 100).length
          : undefined,
        probe: sample && {
          maxLateMs: sample.delay.maxLateMs,
          stalls: sample.signals.stalled,
          renewalFailures: sample.signals.lockRenewalFailed,
          findings: sample.findings.map((item) => item.code),
        },
        match: true,
      }),
    );
  } finally {
    monitor?.stop();
    if (thread) await thread.terminate();
    await Promise.all(
      children.map(async (child) => {
        if (!child.connected) return;
        const exit = once(child, "exit");
        child.disconnect();
        await exit;
      }),
    );
    await plans?.close(true);
    await worker.close(true);
    await Promise.all([queue.close(), events.close()]);
  }
}
try {
  await pool.query(
    await readFile(new URL("../schema.sql", import.meta.url), "utf8"),
  );
  await pool.query("insert into plan_members values ('demo','planner')");
  for (let i = 0; i < 3; i++)
    for (let k = 0; k < modes.length; k++)
      await measure(modes[(i + k) % modes.length], i + 1, 1);
  for (const mode of modes) await measure(mode, 4, 3);
  if (compareQueues) {
    // In the shared queue, all four slots can be occupied before the
    // next notice. Start with a different mode for each seed group.
    for (let i = 0; i < modes.length; i++)
      for (let k = 0; k < modes.length; k++)
        await measure(modes[(i + k) % modes.length], i + 5, 9);
  }
} finally {
  try {
    await pool.end();
  } finally {
    cleanup();
  }
}
