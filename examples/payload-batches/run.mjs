import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import pg from "pg";

process.env.NODE_ENV = "test";
process.env.DEMO_SECRET = randomUUID();
const { default: config, pool } = await import("./payload.config.js");
const { getPayload } = await import("payload");

// Only the controller initializes the development schema, on an empty database.
const check = new pg.Client(pool);
await check.connect();
try {
  const { rows } = await check.query(
    "select 1 from pg_class where relnamespace = 'public'::regnamespace limit 1",
  );
  assert.equal(rows.length, 0, "Use a fresh, disposable payload_demo database");
  const who = await check.query(`select 1 from pg_roles
    where rolname=current_user and current_user='payload_demo'
      and not rolsuper and current_database()='payload_demo'
      and current_setting('server_version_num')::int/10000=17`);
  assert.equal(who.rowCount, 1);
} finally {
  await check.end();
}

const payload = await getPayload({ config });

// All modes have a one-second schedule and the same four arrivals. A single
// shared reader takes up to 2 or 10 jobs. The pairs take one job each.
async function trial(mode, round) {
  const paired = ["pool", "split"].includes(mode);
  const workers = [];
  const entries = new Map();
  const scans = [[], []];
  let held;
  function start(slot) {
    const queue = ["default", "urgent"][slot];
    const selector = mode === "split" ? ["--queue", queue] : ["--all-queues"];
    const limit = paired ? "1" : mode === "larger" ? "10" : "2";
    const child = fork(
      "./node_modules/payload/bin.js",
      ["jobs:run", "--disable-transpile", ...selector, "--limit", limit, "--cron", "* * * * * *"],
      {
        stdio: ["ignore", "ignore", "ignore", "ipc"],
        env: {
          NODE_ENV: "production",
          PGPASSWORD: process.env.PGPASSWORD,
          DEMO_SECRET: process.env.DEMO_SECRET,
          PAYLOAD_CONFIG_PATH: fileURLToPath(new URL("./payload.config.js", import.meta.url)),
        },
      },
    );
    child.on("message", (message) => {
      if (message.type === "handler") {
        assert.ok(!entries.has(message.id), "duplicate handler entry");
        entries.set(message.id, message.at);
      }
      if (message.type === "scan") scans[slot].push(message.at);
      if (message.type === "waiting") held = child;
    });
    workers.push(child);
  }

  const queue = (label, queue = "default") =>
    payload.jobs.queue({
      task: "probe",
      queue,
      input: { label },
    });
  async function read({ id }) {
    const row = await payload.findByID({ collection: "payload-jobs", id, depth: 0 });
    assert.ok(!row.hasError, "Payload reported a job error");
    return row;
  }
  async function until(label, condition) {
    const end = performance.now() + 12_000;
    while (!(await condition())) {
      assert.ok(
        workers.every((w) => w.exitCode === null && !w.signalCode),
        "CLI exited early",
      );
      assert.ok(performance.now() < end, "Timed out waiting for " + label);
      await sleep(40);
    }
  }
  const finished = async (job) => Boolean((await read(job)).completedAt);

  try {
    start(0);
    if (paired) start(1);
    // Ensure both jobs are committed between two ticks in a warm worker.
    await until("workers ready", () => workers.every((_, i) => scans[i].length >= 2));
    const gate = await queue("gate");
    await sleep(22);
    const fast = await queue("fast");
    assert.ok(fast.createdAt > gate.createdAt);
    await until("one worker blocked", () => !!held);
    assert.ok((await read(gate)).processing);
    const firstScanCounts = [scans[0].length, scans[1].length];
    // Two more jobs arrive later in the interval. Urgent first.
    await sleep(190);
    const urgent = await queue("late", "urgent");
    await sleep(25);
    const late = await queue("late");
    await sleep(2200);
    const before = await read(late);
    const beforeFast = await read(fast);
    const beforeUrgent = await read(urgent);
    assert.ok((await read(gate)).processing && !(await finished(gate)));
    const extraScans = [scans[0].length - firstScanCounts[0], scans[1].length - firstScanCounts[1]];
    const releasedAt = Date.now();
    held.send("release");
    await until(
      "drain",
      async () =>
        (await finished(gate)) &&
        (await finished(fast)) &&
        (await finished(late)) &&
        (await finished(urgent)),
    );
    await until("handler IPC", () => entries.size === 4);
    const jobs = {};
    for (const [name, job] of Object.entries({ gate, fast, late, urgent })) {
      const row = await read(job);
      assert.equal(row.processing, false);
      assert.equal(row.log.length, 1);
      const [task] = row.log;
      assert.equal(task.state, "succeeded");
      const start = entries.get(String(job.id));
      jobs[name] = {
        queue: row.queue,
        createdAt: row.createdAt,
        dispatchedAt: task.executedAt,
        startedAt: new Date(start).toISOString(),
        completedAt: row.completedAt,
        waitMs: start - Date.parse(row.createdAt),
      };
      if (name === "gate") jobs[name].timer50ms = task.output;
    }
    assert.equal(entries.size, 4);
    const during = (j) => Date.parse(j.startedAt) < releasedAt;
    assert.ok(during(jobs.gate));
    assert.ok(Date.parse(jobs.gate.createdAt) < Date.parse(jobs.fast.createdAt));
    assert.ok(jobs.gate.timer50ms.samples > 0);
    const probes = { fast: beforeFast, urgent: beforeUrgent, late: before };
    return {
      mode,
      round,
      waitMs: Object.fromEntries(Object.keys(probes).map((name) => [name, jobs[name].waitMs])),
      completedBeforeRelease: Object.keys(probes).filter((name) => probes[name].completedAt),
      startedBeforeRelease: Object.keys(probes).filter((name) => during(jobs[name])),
      scansWhileHeld: extraScans.slice(0, workers.length),
      timer50ms: jobs.gate.timer50ms,
    };
  } finally {
    await Promise.all(
      workers.map(async (child) => {
        if (child.exitCode !== null || child.signalCode) return;
        const stopped = new Promise((r) => child.once("exit", r));
        child.kill();
        await stopped;
      }),
    );
  }
}
try {
  const results = [];
  for (const [round, mode] of ["shared", "pool", "split", "larger"].entries())
    results.push(await trial(mode, round + 1));
  for (const result of results) console.log(JSON.stringify(result));
} finally {
  await payload.destroy();
}
