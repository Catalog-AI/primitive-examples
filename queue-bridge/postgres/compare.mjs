import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { Pool } from "pg";
import { allocate } from "../jobs/allocation.mjs";
import { operationKey, planInput } from "../src/operation.mjs";
import { syntheticPlan } from "../sim/synthetic.mjs";
import { createPostgresStore, membership } from "../src/stores/postgres.mjs";
import { enqueue, leased, queueSchema, simple } from "./worker.mjs";

const password = process.env.LAB_PASSWORD;
if (!/^[0-9a-f]{32}$/.test(password ?? "")) throw Error("Use ./run.sh with local Docker");
const job = { tenantId: "shop", planId: "north", actorId: "planner", sourceVersion: 1 };
const ordinary = { weeks: 12, skus: 500, warehouses: 8, passes: 17000, seed: 10 };
const small = { weeks: 8, skus: 300, warehouses: 8, passes: 4000, seed: 1 };
const schema = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");

function connect(name) {
  assert.ok(["original", "repair", "crash_tx", "crash_save", "conditions", "late_revision", "bad_simple", "bad_leased"].includes(name));
  return new Pool({
    host: "db", database: "lab", user: "lab", password, max: 4,
    options: `-c search_path=${name} -c lock_timeout=2000 -c statement_timeout=10000`,
  });
}

// Each case gets a fresh schema and the same business identity and payload.
async function fixture(name, params, run) {
  const pool = connect(name);
  try {
    await pool.query(`CREATE SCHEMA ${name}`);
    await pool.query(schema + queueSchema);
    await pool.query("INSERT INTO plan_members VALUES ('shop','planner')");
    await pool.query("INSERT INTO plan_sources VALUES ('shop','north',1,$1)", [syntheticPlan(params)]);
    assert.ok((await enqueue(pool, job)).inserted);
    assert.equal((await enqueue(pool, job)).inserted, false);
    return await run(pool);
  } finally {
    await pool.end();
  }
}

async function report(pool, version = 1) {
  const { rows } = await pool.query(
    "SELECT output FROM allocation_reports WHERE tenant_id='shop' AND plan_id='north' AND source_version=$1", [version],
  );
  assert.equal(rows.length, 1);
  return rows[0].output;
}

async function measure(pool, worker) {
  const start = performance.now();
  let last = start, maxDelay = 0;
  function tick() {
    const now = performance.now();
    maxDelay = Math.max(maxDelay, now - last - 50);
    last = now;
  }
  const timer = setInterval(tick, 50);
  let result, transactionAgeMs;
  try {
    result = await worker(pool, {
      beforeCommit: async (tx) => {
        const { rows: [row] } = await tx.query(
          "SELECT round(1000 * extract(epoch FROM clock_timestamp() - transaction_timestamp()))::int AS age",
        );
        transactionAgeMs = row.age;
      },
    });
    tick();
  } finally {
    clearInterval(timer);
  }
  const wallMs = Math.round(performance.now() - start);
  assert.equal(result.state, "written");
  const boundaries = worker === simple ? { transactionAgeMs } : {
    claimMs: Math.round(result.claimMs), saveMs: Math.round(result.saveMs), publishMs: Math.round(result.publishMs),
  };
  return {
    timings: { wallMs, maxTimerDelayMs: Math.round(maxDelay), ...boundaries },
    output: await report(pool),
  };
}

async function killWorker(name) {
  const child = fork(new URL(import.meta.url), [name], {
    env: { LAB_PASSWORD: password }, timeout: 20000, execArgv: [],
  });
  const checkpoints = [];
  child.on("message", (checkpoint) => {
    checkpoints.push(checkpoint);
    child.kill("SIGKILL");
  });
  const [code, signal] = await once(child, "exit");
  assert.deepEqual(checkpoints, [name]);
  assert.equal(signal, "SIGKILL", `child exited before injection (code ${code})`);
}

async function crashBeforeCommit(pool) {
  await killWorker("crash_tx");
  const died = performance.now();
  const { rows: [row] } = await pool.query("SELECT state, staged_output FROM plan_operations");
  assert.deepEqual(row, { state: "pending", staged_output: null });
  assert.equal((await pool.query("SELECT 1 FROM allocation_reports")).rowCount, 0);
  const start = performance.now();
  assert.equal((await simple(pool)).state, "written");
  const finished = performance.now();
  return { redeliveryMs: Math.round(finished - start), recoveryMs: Math.round(finished - died), output: await report(pool) };
}

async function crashAfterSave(pool) {
  await killWorker("crash_save");
  const died = performance.now();
  const { rows: [old] } = await pool.query(`
    SELECT operation_key AS "operationKey", lease_id AS "leaseId", tenant_id AS "tenantId",
      staged_output AS saved FROM plan_operations WHERE state='pending'`);
  assert.ok(old.saved);
  assert.equal((await pool.query("SELECT 1 FROM allocation_reports")).rowCount, 0);
  assert.equal(await leased(pool), null, "live lease reclaimed");
  const waiting = performance.now();
  while ((await pool.query("SELECT 1 FROM plan_operations WHERE lease_until > clock_timestamp()")).rowCount) {
    assert.ok(performance.now() - waiting < 7000, "lease did not expire");
    await sleep(50);
  }
  const ready = performance.now();
  await assert.rejects(createPostgresStore(pool).finish(old, job, membership(pool)), { code: "lease_lost" });
  const start = performance.now();
  const restored = await leased(pool, { executor: { compute: () => assert.fail("recomputed saved result") } });
  const finished = performance.now();
  assert.equal(restored.resumed, true);
  const output = await report(pool);
  assert.deepEqual(output, old.saved);
  assert.equal(await leased(pool), null);
  return {
    waitMs: Math.round(ready - waiting), redeliveryMs: Math.round(finished - start),
    recoveryMs: Math.round(finished - died), output,
  };
}

async function lateRevision(pool) {
  const edited = syntheticPlan({ passes: 2 });
  edited.skus[0].demand[0] += 100;
  const expected = allocate(planInput(operationKey("shop", "north", 2), edited));

  // Pause the first worker after staging, outside its database transaction.
  const old = await leased(pool, { afterSave: async (op) => {
    assert.equal(op.stagedOutput.totals.demand + 100, expected.totals.demand);
    const edit = await pool.query(`UPDATE plan_sources SET source_version=2, plan=$1
      WHERE tenant_id='shop' AND plan_id='north' AND source_version=1`, [edited]);
    assert.equal(edit.rowCount, 1);
    assert.ok((await enqueue(pool, { ...job, sourceVersion: 2 })).inserted);
    assert.equal((await leased(pool)).state, "written");
    assert.deepEqual(await report(pool, 2), expected);

    // The first worker still owns revision 1. Its lease cannot authorize stale input.
    const live = await pool.query(`SELECT 1 FROM plan_operations
      WHERE operation_key=$1 AND lease_id=$2 AND source_version=1 AND state='pending'
        AND staged_output IS NOT NULL AND lease_until > clock_timestamp()`, [op.operationKey, op.leaseId]);
    assert.equal(live.rowCount, 1);
  } });
  assert.equal(old.state, "superseded");
  assert.deepEqual((await pool.query(`SELECT source_version, state FROM plan_operations
    ORDER BY source_version`)).rows, [
    { source_version: 1, state: "superseded" }, { source_version: 2, state: "written" },
  ]);
  assert.deepEqual((await pool.query("SELECT source_version, output FROM allocation_reports")).rows,
    [{ source_version: 2, output: expected }]);
}

async function conditions(pool) {
  // A second poller must skip a locked row and make progress elsewhere.
  await pool.query("INSERT INTO plan_sources SELECT tenant_id,'south',1,plan FROM plan_sources");
  await enqueue(pool, { ...job, planId: "south" });
  const tx = await pool.connect();
  try {
    await tx.query("BEGIN");
    await tx.query("SELECT 1 FROM plan_operations WHERE plan_id='north' FOR UPDATE");
    assert.equal((await leased(pool)).state, "written");
    assert.deepEqual((await pool.query("SELECT plan_id FROM allocation_reports")).rows, [{ plan_id: "south" }]);
  } finally {
    await tx.query("ROLLBACK");
    tx.release();
  }
  // A plan revision and revoked access must each survive the publication race.
  const revised = await leased(pool, { afterSave: () =>
    pool.query("UPDATE plan_sources SET source_version=2 WHERE plan_id='north'") });
  assert.equal(revised.state, "superseded");
  await enqueue(pool, { ...job, sourceVersion: 2 });
  const revoked = await leased(pool, { afterSave: () =>
    pool.query("DELETE FROM plan_members WHERE actor_id='planner'") });
  assert.equal(revoked.code, "forbidden");
  assert.equal((await pool.query("SELECT 1 FROM allocation_reports WHERE plan_id='north'")).rowCount, 0);

  // Restore membership and route a new revision through the original path.
  await pool.query("INSERT INTO plan_members VALUES ('shop','planner')");
  for (const [sourceVersion, worker] of [[3, simple], [4, leased]]) {
    await pool.query("UPDATE plan_sources SET source_version=$1 WHERE plan_id='north'", [sourceVersion]);
    await enqueue(pool, { ...job, sourceVersion });
    assert.equal((await worker(pool)).state, "written");
  }
  assert.equal((await report(pool, 3)).checksum, (await report(pool, 4)).checksum);
}

// A single poller cannot skip its own rolled-back claim. Simulate an import
// with a missing actor, then one with evidence of a previous submission.
async function queueOrder(pool, worker) {
  const other = { ...job, tenantId: "second", actorId: "reader" };
  const plan = syntheticPlan({ seed: 91 });
  await pool.query("INSERT INTO plan_members VALUES ('second','reader')");
  await pool.query("INSERT INTO plan_sources VALUES ('second','north',1,$1)", [plan]);
  await enqueue(pool, other);
  await pool.query("INSERT INTO plan_sources VALUES ('shop','west',1,$1)", [plan]);
  await enqueue(pool, { ...job, planId: "west" });
  await pool.query(`
    UPDATE plan_operations SET requested_by='', ready_at=now()-interval '2 minutes'
    WHERE tenant_id='shop' AND plan_id='north';
    UPDATE plan_operations SET requested_by='', ready_at=now()-interval '1 minute',
      submit_attempts=1, deliveries=3 WHERE plan_id='west'
  `);
  assert.deepEqual(await worker(pool), { state: "blocked", code: "invalid_queue_entry" });
  assert.deepEqual(await worker(pool), { state: "pending", code: "reconcile" });
  assert.equal((await worker(pool)).state, "written");
  assert.equal(await worker(pool), null);
  const rows = await pool.query(`
    SELECT state, deliveries, submit_attempts, ready_at='infinity' AS held
    FROM plan_operations WHERE tenant_id='shop' ORDER BY plan_id
  `);
  assert.deepEqual(rows.rows, [
    { state: "blocked", deliveries: 0, submit_attempts: 0, held: false },
    { state: "pending", deliveries: 3, submit_attempts: 1, held: true },
  ]);
  const expected = allocate(planInput(operationKey("second", "north", 1), plan));
  assert.deepEqual((await pool.query("SELECT tenant_id, output FROM allocation_reports")).rows,
    [{ tenant_id: "second", output: expected }]);
}

async function main() {
  const baseline = await fixture("original", ordinary, async (pool) => {
    const version = (await pool.query("SHOW server_version")).rows[0].server_version;
    assert.match(version, /^17\./);
    return { version, ...await measure(pool, simple) };
  });
  const repair = await fixture("repair", ordinary, (pool) => measure(pool, leased));
  assert.deepEqual(repair.output, baseline.output);
  const rollback = await fixture("crash_tx", small, crashBeforeCommit);
  const resume = await fixture("crash_save", small, crashAfterSave);
  assert.deepEqual(resume.output, rollback.output);
  await fixture("bad_simple", {}, (pool) => queueOrder(pool, simple));
  await fixture("bad_leased", {}, (pool) => queueOrder(pool, leased));
  await fixture("conditions", { passes: 2 }, conditions);
  await fixture("late_revision", { passes: 2 }, lateRevision);
  console.log(JSON.stringify({
    node: process.version, postgres: baseline.version,
    ordinary: { ...ordinary, simple: baseline.timings, leased: repair.timings, checksum: repair.output.checksum },
    interrupted: {
      ...small, simpleRecomputeMs: rollback.redeliveryMs, leaseWaitMs: resume.waitMs,
      resumeMs: resume.redeliveryMs, simpleRecoveryMs: rollback.recoveryMs, leasedRecoveryMs: resume.recoveryMs,
      checksum: resume.output.checksum,
    },
    checks: "identical reports, duplicate enqueue, skip locked, malformed queue head, pending review, stale claim, revision, late publication, revocation, rollback and resume passed",
  }, null, 2));
}

// Only the forked test worker dies. The parent and database keep running.
if (process.send) {
  const name = process.argv[2];
  const pool = connect(name);
  const suspend = () => new Promise(() => process.send(name));
  if (name === "crash_tx") await simple(pool, { beforeCommit: suspend });
  else await leased(pool, { leaseMs: 4000, afterSave: suspend });
  throw Error("expected worker termination");
} else {
  await main();
}
