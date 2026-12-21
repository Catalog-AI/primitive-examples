import { existsSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { once } from "node:events";
import assert from "node:assert/strict";
import pg from "pg";
import * as modern from "bullmq";
import * as original from "original";

assert(
  existsSync("/.dockerenv") &&
    /^[0-9a-f]{32}$/.test(process.env.PGPASSWORD ?? ""),
  "Use sh run.sh with a disposable database.",
);
const init = process.argv[2] === "init";
const fast = process.argv[2] === "smoke";
assert(init || fast || process.argv[2] === "measure");
const idleMs = fast ? 13500 : 335000;
const interval = fast ? 4000 : 320000;
const lease = fast ? 1000 : 30000;
const ctrl = fast ? 1700 : 30000;
const event = (type, name, other = {}) =>
  console.log(
    "EVENT|" + JSON.stringify({ at: Date.now(), type, name, ...other }),
  );
const fail = (e) => {
  console.error(e.stack ?? "Worker failed");
  process.exit(1);
};
const deadline = setTimeout(
  () => fail(Error("bounded study time expired")),
  fast ? 35000 : 734000,
);
deadline.unref();
const conn = (database) => ({
  host: "127.0.0.1",
  port: 5432,
  user: "queue_demo",
  database,
});
const version = (name) => (name === "original" ? original : modern);
const cases = [
  ["empty", {}],
  ["original", { future: true }],
  ["future", { future: true }],
  ["longwait", { drainDelay: 3600 }],
  ["slowscan", { future: true, stalledInterval: interval }],
  ["ondemand", { future: true, one: true }],
  ["scheduled", { scheduled: true }],
  ["timedscheduled", { scheduled: true, one: true }],
  ["coldscheduled", { scheduled: true, one: true }],
  ["normalclaim", { claim: true }],
  ["slowclaim", { claim: true, stalledInterval: interval }],
];
// No connection strings or external database targets are accepted.
async function setup() {
  for (const [name] of cases) {
    const sql = new pg.Client(conn(name));
    await sql.connect();
    try {
      const { rows } = await sql.query(
        "SELECT current_user, current_database(), rolsuper FROM pg_roles WHERE rolname = current_user",
      );
      assert.deepEqual(rows, [
        { current_user: "queue_demo", current_database: name, rolsuper: false },
      ]);
      await version(name).runMigrations(sql);
    } finally {
      await sql.end();
    }
  }
}

const queueName = "rollup";
function producer(name) {
  const { Queue, createPostgresBackend } = version(name);
  const q = new Queue(
    queueName,
    { connection: conn(name) },
    createPostgresBackend,
  );
  q.on("error", fail);
  return q;
}
function worker(name, run, opts) {
  const { Worker, createPostgresBackend } = version(name);
  const w = new Worker(
    queueName,
    run,
    { connection: conn(name), autorun: false, ...opts },
    createPostgresBackend,
  );
  w.on("error", fail);
  w.on("failed", (_job, e) => fail(e));
  return w;
}
async function study([
  name,
  { claim = false, one = false, future = false, scheduled = false, ...options },
]) {
  const cfg = {
    ...(fast ? { lockDuration: lease, stalledInterval: ctrl } : {}),
    ...options,
  };
  const before = producer(name);
  if (future) await before.add("later", { value: 10 }, { delay: 1200000 });
  let startAt;
  if (scheduled) {
    const delay = idleMs;
    const job = await before.add("now", { value: 21 }, { delay });
    const due = job.timestamp + delay;
    // Model two external launch times in a warm Node process. No OS scheduler is measured.
    const wakeLate = name === "coldscheduled" ? (fast ? 2700 : 60000) : 0;
    startAt = due + wakeLate;
    event("waiting", name, { due, wakeLate });
  }
  // Leave a real claim behind. No process or connection outside the lab is stopped.
  if (claim) {
    const job = await before.add("now", { value: 21 });
    const first = worker(name, null, cfg);
    await first.waitUntilReady();
    const active = await first.getNextJob("first-owner", { block: false });
    assert.equal(active.id, job.id);
    event("claimed", name, { id: active.id });
    await first.close(true);
    assert.equal(await job.getState(), "active");
  }
  await before.close();
  // On-demand arms have no worker during their idle windows.
  if (one) {
    event("idle-start", name, { one, scheduled, future });
    await sleep(startAt == null ? idleMs : Math.max(0, startAt - Date.now()));
    event("idle-stop", name);
  }
  const w = worker(
    name,
    async (job) => {
      event("started", name, { job: job.name, id: job.id });
      return job.data.value * 2;
    },
    cfg,
  );
  const finished = once(w, "completed");
  w.on("stalled", (id) => event("stalled", name, { id }));
  let running;
  if (!one) {
    const drained = once(w, "drained");
    running = w.run().catch(fail);
    await drained;
    // Exclude the initial LISTEN subscription and queue setup from the comparison.
    await sleep(fast ? 180 : 1700);
  }
  if (!one)
    event("idle-start", name, {
      one,
      claim,
      future,
      scheduled,
      stalledInterval: w.opts.stalledInterval,
      drainDelay: w.opts.drainDelay,
      lease: w.opts.lockDuration,
    });
  if (!claim && !scheduled) {
    if (!one) {
      await sleep(idleMs);
      event("idle-stop", name);
    }
    const after = producer(name);
    await after.add("now", { value: 21 });
    await after.close();
  }
  if (one) running = w.run().catch(fail);
  const [job, result] = await finished;
  assert.equal(job.name, "now");
  assert.equal(result, 42);
  event("completed", name, { id: job.id, result });
  await w.close();
  await running;
}
if (init) await setup();
else {
  const check = new pg.Client(conn("empty"));
  await check.connect();
  const server = (await check.query("show server_version")).rows[0]
    .server_version;
  await check.end();
  event("study", fast ? "smoke" : "full", {
    server,
    node: process.version,
    idleMs,
    interval,
    ctrl,
    lease,
  });
  await Promise.all(cases.map(study));
  event("done", "all");
}
