// Disposable fixtures only. No external service or application database by default.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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

const createMonitor = process.env.WORKER_DELAY === "1"
  ? (await import("@primitivesystemsdev/worker-delay")).createMonitor
  : undefined;
const option = process.argv.slice(2);
if (
  option.length > 1 ||
  (option.length === 1 && option[0] !== "--sandbox-local")
)
  throw Error("Usage: node integration/compare.mjs [--sandbox-local]");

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
const hosted = option.length ? await localTarget() : undefined;
delete process.env.JOBS_API_KEY;
const modes = hosted ? ["inline", "thread", "hosted"] : ["inline", "thread"];
const { connection, database, cleanup } = await startServices();
const pool = new Pool(database);
const store = createPostgresStore(pool),
  authorize = membership(pool);

async function measure(mode, repeat, count) {
  const queueName = "sample-" + randomUUID();
  const queue = new Queue(queueName, { connection }),
    events = new QueueEvents(queueName, { connection });
  const bridge = createPlanBridge({
    store,
    authorize,
    rollout: () => mode,
    hosted,
  });
  const processPlan = createPlanProcessor({ UnrecoverableError, bridge });
  const notices = [];
  const worker = new Worker(
    queueName,
    (job) => {
      if (job.name !== "notice") return processPlan(job);
      notices.push(Date.now() - job.data.at);
    },
    { connection, concurrency: 4, lockDuration: 120_000 },
  );
  const monitor = createMonitor?.({
    lockDurationMs: worker.opts.lockDuration,
    lockRenewTimeMs: worker.opts.lockRenewTime,
    stalledIntervalMs: worker.opts.stalledInterval,
  });
  monitor?.attach(worker);
  let thread;
  try {
    await Promise.all([events.waitUntilReady(), worker.waitUntilReady()]);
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
      workerData: { queue: queueName, connection },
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
          attempts: 90,
          backoff: { type: "fixed", delay: 500 },
          removeOnComplete: false,
        });
        const job = await queue.getJob(jobId);
        const result = await job.waitUntilFinished(events, 360000);
        assert.equal(result.written, true);
      }),
    );
    const totalMs = Math.round(performance.now() - t0);
    await sleep(210);
    thread.postMessage("stop");
    const [sent] = await once(thread, "message");
    for (let i = 0; i < 120 && notices.length < sent; i++) await sleep(50);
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
    console.log(
      JSON.stringify({
        mode: mode === "hosted" ? "local-docker" : mode,
        repeat,
        count,
        totalMs,
        notices: sent,
        slowestNoticeMs: Math.max(...notices),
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
} finally {
  try {
    await pool.end();
  } finally {
    cleanup();
  }
}
