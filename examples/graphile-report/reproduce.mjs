import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { Logger, makeWorkerUtils, run } from "graphile-worker";
import pg from "pg";

let stage = "database preflight";
function fail(reason) {
  console.error(`Report order check failed at ${stage} (${reason}). Discard the disposable database.`);
  process.exit(1);
}
if (!process.env.PGPASSWORD) fail("set PGPASSWORD");
const watchdog = setTimeout(() => fail("30s timeout"), 30_000);
const pool = new pg.Pool({
  host: "127.0.0.1",
  port: 5432,
  user: "graphile_demo",
  database: "graphile_demo",
  password: process.env.PGPASSWORD,
  ssl: false,
  connectionTimeoutMillis: 3000,
});
pool.on("error", () => fail("pool error"));
pool.on("connect", (client) => client.on("error", () => fail("client error")));
const options = { pgPool: pool, schema: "order_queue", logger: new Logger(() => () => {}) };

async function setup() {
  const {
    rows: [db],
  } = await pool.query(`
    select current_user = 'graphile_demo' and current_database() = 'graphile_demo'
      and not rolsuper and current_setting('server_version_num')::int / 10000 = 17
      and to_regnamespace('order_queue') is null
      and to_regnamespace('order_demo') is null as ready
    from pg_roles where rolname = current_user`);
  assert.equal(db.ready, true);
  await pool.query(`
    create schema order_demo;
    create table order_demo.reports (
      variant text, tenant text, report_id int, revision int not null,
      units int not null, unit_cents int not null,
      published_revision int, total_cents int, primary key (variant, tenant, report_id)
    );
    insert into order_demo.reports (variant, tenant, report_id, revision, units, unit_cents)
    values ('atomic','A',7,1,3,11),
           ('delayed','A',7,1,3,11), ('versioned','A',7,1,3,11),
           ('unchecked','A',7,1,3,11), ('guarded','A',7,1,3,11),
           ('shared','A',7,1,3,11), ('shared','B',7,1,3,19),
           ('scoped','A',7,1,3,11), ('scoped','B',7,1,3,19)`);
}

// Variant separates experiments. The shared case deliberately omits tenant.
async function enqueue(producer, variant, tenant, afterRead) {
  const {
    rows: [snapshot],
  } = await pool.query(
    `
    select variant, tenant, report_id, revision, units, unit_cents
      from order_demo.reports where variant=$1 and tenant=$2 and report_id=7`,
    [variant, tenant],
  );
  await afterRead?.();
  const scope = variant === "shared" ? "render:shared:7" : `render:${variant}:${tenant}:7`;
  const jobKey = variant === "versioned" ? `${scope}:${snapshot.revision}` : scope;
  const job = await producer.addJob("render", snapshot, {
    jobKey,
    jobKeyMode: "replace",
    maxAttempts: 1,
  });
  assert.ok(job.id);
  return job.id;
}

async function editReport(variant) {
  const edit = await pool.query(
    `update order_demo.reports set revision=2, unit_cents=37
    where variant=$1 and tenant='A' and report_id=7 and revision=1`,
    [variant],
  );
  assert.equal(edit.rowCount, 1);
}

// Both submissions finish before any consumer starts. The older read arrives last.
const pendingWrites = { delayed: [], versioned: [] };
async function delayedProducer(producer, variant) {
  let newer;
  const older = await enqueue(producer, variant, "A", async () => {
    await editReport(variant);
    newer = await enqueue(producer, variant, "A");
  });
  assert.equal(older === newer, variant === "delayed");
}

const gates = new Map();
async function render({ variant, tenant, report_id, revision, units, unit_cents }) {
  const gate = gates.get(variant);
  if (gate && revision === 1) {
    // Hold only this task, with no open transaction or checked-out connection.
    gate.started.resolve();
    await gate.newerCommitted.promise;
  }
  const guard = variant === "unchecked" ? "" : "and revision = $4";
  const { rowCount } = await pool.query(
    `
    update order_demo.reports set published_revision=$4, total_cents=$5
     where variant=$1 and tenant=$2 and report_id=$3 ${guard}`,
    [variant, tenant, report_id, revision, units * unit_cents],
  );
  const stale = revision === 1 && ["guarded", "delayed", "versioned"].includes(variant);
  assert.equal(rowCount, stale ? 0 : 1);
  pendingWrites[variant]?.push([revision, rowCount]);
  if (gate) {
    gate.writes.push([revision, rowCount]);
    if (revision === 2) gate.newerCommitted.resolve();
    else gate.finished.resolve();
  }
}

async function race(runner, variant) {
  stage = variant;
  const gate = {
    started: Promise.withResolvers(),
    newerCommitted: Promise.withResolvers(),
    finished: Promise.withResolvers(),
    writes: [],
  };
  gates.set(variant, gate);
  const first = await enqueue(runner, variant, "A");
  await gate.started.promise;
  await editReport(variant);
  const second = await enqueue(runner, variant, "A");
  assert.notEqual(first, second);
  await gate.finished.promise;
  assert.deepEqual(gate.writes, [
    [2, 1],
    [1, variant === "unchecked" ? 1 : 0],
  ]);
}

// One writer owns the source row. Use the values returned by that edit.
async function editAndSchedule() {
  const sql = `
    with changed as (
      update order_demo.reports set revision=revision+1, unit_cents=$1
       where variant='atomic' and tenant='A' and report_id=7 and revision=$2
       returning variant, tenant, report_id, revision, units, unit_cents
    )
    select (order_queue.add_job(
      'render', row_to_json(changed),
      max_attempts := 1, job_key := 'render:atomic:A:7', job_key_mode := 'replace'
    )).id from changed`;
  const state = async (connection) => {
    const { rows: [row] } = await connection.query(`
      select revision, unit_cents,
             (select count(*)::int from order_queue.jobs where key='render:atomic:A:7') as jobs
        from order_demo.reports where variant='atomic' and tenant='A' and report_id=7`);
    return row;
  };
  const original = { revision: 1, unit_cents: 11, jobs: 0 };
  const edited = { revision: 2, unit_cents: 37, jobs: 1 };
  const writer = await pool.connect();
  try {
    await writer.query("begin");
    assert.equal((await writer.query(sql, [37, 1])).rowCount, 1);
    assert.deepEqual(await state(writer), edited);
    assert.deepEqual(await state(pool), original);
    await writer.query("rollback");
  } finally {
    writer.release();
  }
  const rolledBack = await state(pool);
  assert.deepEqual(rolledBack, original);
  // The same single statement now commits. A late edit based on v1 loses.
  assert.equal((await pool.query(sql, [37, 1])).rowCount, 1);
  assert.equal((await pool.query(sql, [90, 1])).rowCount, 0);
  const committed = await state(pool);
  assert.deepEqual(committed, edited);
  return { rolledBack, committed };
}

async function main() {
  await setup();
  stage = "pending key replacement";
  const producer = await makeWorkerUtils(options);
  // Before any consumer starts, both pending jobs are replaceable.
  try {
    assert.equal(await enqueue(producer, "shared", "A"), await enqueue(producer, "shared", "B"));
    assert.notEqual(await enqueue(producer, "scoped", "A"), await enqueue(producer, "scoped", "B"));
    await delayedProducer(producer, "delayed");
    await delayedProducer(producer, "versioned");
  } finally {
    await producer.release();
  }

  stage = "transactional edit and enqueue";
  const transaction = await editAndSchedule();

  const events = new EventEmitter();
  const done = Promise.withResolvers();
  let successes = 0;
  events.on("job:success", () => {
    if (++successes === 11) done.resolve();
  });
  for (const event of ["job:error", "worker:fatalError", "pool:fatalError"]) {
    events.on(event, () => fail(event));
  }
  stage = "start worker";
  const runner = await run({
    ...options,
    events,
    taskList: { render },
    noHandleSignals: true,
    parsedCronItems: [],
    preset: { worker: { concurrentJobs: 2, pollInterval: 100, completeJobBatchDelay: 0 } },
  });
  runner.promise.catch(() => fail("runner error"));
  await race(runner, "unchecked");
  await race(runner, "guarded");
  stage = "drain";
  await done.promise;
  await runner.stop();
  await runner.promise;
  assert.equal(successes, 11);
  // Distinct pending keys preserve both snapshots. No assumption about finish order.
  assert.deepEqual(pendingWrites.delayed, [[1, 0]]);
  assert.deepEqual(pendingWrites.versioned.sort(([a], [b]) => a - b), [[1, 0], [2, 1]]);
  assert.equal((await pool.query("select 1 from order_queue.jobs limit 1")).rowCount, 0);

  stage = "publication check";
  const { rows } = await pool.query(`select variant, tenant, revision, published_revision, total_cents
    from order_demo.reports order by variant collate "C", tenant collate "C"`);
  assert.deepEqual(
    rows.map((r) => Object.values(r)),
    [
      ["atomic", "A", 2, 2, 111],
      ["delayed", "A", 2, null, null],
      ["guarded", "A", 2, 2, 111],
      ["scoped", "A", 1, 1, 33],
      ["scoped", "B", 1, 1, 57],
      ["shared", "A", 1, null, null],
      ["shared", "B", 1, 1, 57],
      ["unchecked", "A", 2, 1, 33],
      ["versioned", "A", 2, 2, 111],
    ],
  );
  await pool.end();
  clearTimeout(watchdog);
  console.log(
    JSON.stringify(
      {
        successes,
        remaining: 0,
        transaction,
        pendingWrites,
        writes: Object.fromEntries([...gates].map(([name, gate]) => [name, gate.writes])),
        reports: rows,
      },
      null,
      2,
    ),
  );
}

main().catch(() => fail("unexpected result or database error"));
