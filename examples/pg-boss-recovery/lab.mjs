import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findPackageJSON } from "node:module";
import { setTimeout as pause } from "node:timers/promises";
import { Pool } from "pg";
import { PgBoss } from "pg-boss";
import { identify } from "./operation.mjs";
import { confirm, reserve, resolveLabel, schema } from "./receipts.mjs";

if (!process.env.LAB_PASSWORD) throw new Error("Use ./run.sh to create a disposable database");
const pgBoss = JSON.parse(readFileSync(findPackageJSON("pg-boss", import.meta.url), "utf8")).version;
assert.equal(pgBoss, "12.43.0");

const db = { host: "db", database: "lab", user: "lab", password: process.env.LAB_PASSWORD, max: 6 };
const pool = new Pool(db);
const boss = new PgBoss({ ...db, superviseIntervalSeconds: 1, monitorIntervalSeconds: 1 });
const errors = [];
boss.on("error", (error) => errors.push(error));
const poll = { pollingIntervalSeconds: 0.5 };
const input = { tenant: "shop", shipment: "lost-reply", grams: 500 };
const changed = { ...input, grams: 900 };

async function waitFor(name, id, state) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (errors.length) throw errors[0];
    const [job] = await boss.findJobs(name, { where: { id } });
    if (job?.state === state) return job;
    if (job?.state === "failed") throw new Error(JSON.stringify(job.output));
    await pause(100);
  }
  throw new Error(`timed out waiting for ${name} to reach ${state}`);
}

async function databaseOnly() {
  const name = "db-only";
  await pool.query("CREATE TABLE weights (key text PRIMARY KEY, grams integer NOT NULL)");
  await boss.createQueue(name, { retryLimit: 1, retryDelay: 0 });
  const start = performance.now();
  const id = await boss.send(name, input);
  const before = [];
  await boss.work(name, { ...poll, transactional: true }, async ([job], tx) => {
    const { key } = identify(job.data);
    const { rows } = await tx.executeSql("SELECT * FROM weights WHERE key = $1", [key]);
    before.push(rows.length);
    await tx.executeSql("INSERT INTO weights VALUES ($1, $2)", [key, job.data.grams]);
    if (job.retryCount === 0) throw new Error("fault after INSERT, before completion");
    return { grams: job.data.grams };
  });
  const job = await waitFor(name, id, "completed");
  const elapsedMs = Math.round(performance.now() - start);
  const { rows } = await pool.query("SELECT grams FROM weights");
  assert.deepEqual(before, [0, 0]);
  assert.equal(job.retryCount, 1);
  assert.deepEqual(rows, [{ grams: input.grams }]);
  assert.deepEqual(job.output, rows[0]);
  return { elapsedMs, attempts: before.length, rowsAtRetry: before[1], committedRows: rows.length, state: job.state };
}

// Fault injection only. In application code, stop when job.signal aborts.
async function expiryDuringQuery() {
  const name = "expiry";
  await pool.query("CREATE TABLE late_writes (value integer NOT NULL)");
  await boss.createQueue(name, { expireInSeconds: 1, retryLimit: 0 });
  const attempted = Promise.withResolvers();
  await boss.work(name, { ...poll, transactional: true }, async ([job], tx) => {
    await tx.executeSql("SELECT pg_sleep(2)");
    // Deliberately try one more statement after pg-boss starts rollback.
    if (!job.signal.aborted) throw new Error("expected an expired handler");
    try {
      await tx.executeSql("INSERT INTO late_writes VALUES (1)");
      attempted.resolve("accepted");
    } catch (error) {
      attempted.resolve(error.message);
      throw error;
    }
  });
  const id = await boss.send(name, {});
  const failed = await waitFor(name, id, "failed");
  // The supervisor can observe failure before the handler finishes unwinding.
  const lateWrite = await Promise.race([attempted.promise, pause(5000, "no late query", { ref: false })]);
  assert.equal(lateWrite, "Transaction is already settled");
  assert.equal((await pool.query("SELECT * FROM late_writes")).rowCount, 0);
  return { state: failed.state, lateWrite, committedRows: 0 };
}

async function audit(key) {
  const response = await fetch("http://carrier:8080/audit", {
    headers: { "idempotency-key": key }, signal: AbortSignal.timeout(3000),
  });
  assert.equal(response.status, 200);
  return response.json();
}

async function lostAcknowledgement() {
  const name = "labels";
  await pool.query(schema);
  await boss.createQueue(name, { heartbeatSeconds: 10, expireInSeconds: 60, retryLimit: 1, retryDelay: 0 });
  const id = await boss.send(name, input);
  const [first] = await boss.fetch(name);
  assert.equal(first.id, id);
  assert.equal((await boss.touch(name, first)).affected, 1);
  const start = performance.now();
  const old = await reserve(pool, first.data);
  await assert.rejects(reserve(pool, input), /lease busy/);
  await assert.rejects(reserve(pool, changed), /operation input changed/);
  await assert.rejects(resolveLabel(pool, first.data, old), /fetch failed/);

  // Abandon the first attempt. No fail(), complete() or further heartbeats.
  // The harness reads /audit. The application uses only /labels.
  const remote = await audit(old.key);
  assert.ok(remote.label);
  assert.equal((await pool.query("SELECT label FROM label_receipts")).rows[0].label, null);
  // In a separate operation a worker disappeared *before* the POST.
  const unsent = { ...input, shipment: "never-sent" };
  const abandoned = await reserve(pool, unsent);
  assert.equal(await audit(abandoned.key), null);
  await waitFor(name, id, "active");
  console.error("Label committed remotely. Waiting for pg-boss to detect the missed heartbeat…");
  const retry = await waitFor(name, id, "retry");
  const detectionMs = Math.round(performance.now() - start);
  assert.match(JSON.stringify(retry.output), /heartbeat timeout/);

  await boss.work(name, poll, async ([job]) => {
    const claim = await reserve(pool, job.data);
    if (job.id === id) {
      assert.equal(claim.generation, 2);
      // Passing the fetched job lets pg-boss check both ID and retry count.
      assert.equal((await boss.complete(name, first)).affected, 0);
      assert.equal((await boss.touch(name, first)).affected, 0);
      await assert.rejects(confirm(pool, old, remote), /stale lease/);
      await assert.rejects(confirm(pool, claim, { ...remote, digest: "wrong" }), /receipt does not match/);
    }
    return resolveLabel(pool, job.data, claim, job.signal);
  });
  const recovered = await waitFor(name, id, "completed");
  assert.equal(recovered.retryCount, 1);
  assert.deepEqual(recovered.output, { label: remote.label, source: "lookup" });

  // A duplicate producer created a *different* pg-boss job for the same label.
  const duplicateId = await boss.send(name, input);
  assert.notEqual(duplicateId, id);
  const duplicate = await waitFor(name, duplicateId, "completed");
  assert.deepEqual(duplicate.output, { label: remote.label, source: "local" });
  await assert.rejects(reserve(pool, changed), /operation input changed/);
  const { rows } = await pool.query("SELECT generation, label FROM label_receipts WHERE key = $1", [old.key]);
  assert.deepEqual(rows, [{ generation: 2, label: remote.label }]);
  const final = await audit(old.key);
  assert.equal(final.submissions, 1);
  assert.equal(final.lookups, 1);

  // Reclaiming an expired reservation alone tells us nothing about the effect.
  const missing = await waitFor(name, await boss.send(name, unsent), "completed");
  assert.equal(missing.output.source, "submission");
  assert.equal((await audit(abandoned.key)).submissions, 1);
  assert.equal((await reserve(pool, unsent)).generation, 2);
  return {
    attempts: recovered.retryCount + 1, state: recovered.state, detectionMs,
    submissions: final.submissions, lookups: final.lookups, receipts: rows.length,
    duplicateSource: duplicate.output.source, staleAttemptRejected: true, changedInputRejected: true,
    separateMissingEffectSource: missing.output.source,
  };
}

// Probe the provider's contract on a different key so this check cannot
// accidentally make the lost-reply path look safer than it is.
async function providerContract() {
  const probe = { ...input, shipment: "contract" };
  const post = (body) => fetch("http://carrier:8080/labels", {
    method: "POST", headers: { "idempotency-key": identify(probe).key },
    body: JSON.stringify(body), signal: AbortSignal.timeout(3000),
  });
  const first = await (await post(probe)).json();
  const repeated = await (await post(probe)).json();
  assert.ok(first.label);
  assert.equal(first.label, repeated.label);
  assert.equal(repeated.submissions, 2);
  assert.equal((await post({ ...probe, grams: 901 })).status, 409);
}

try {
  await boss.start();
  const postgres = (await pool.query("SHOW server_version")).rows[0].server_version;
  assert.match(postgres, /^17\./);
  const localWrite = await databaseOnly();
  const expiredHandler = await expiryDuringQuery();
  await providerContract();
  const externalLabel = await lostAcknowledgement();
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ node: process.version, postgres, pgBoss, localWrite, expiredHandler, externalLabel }, null, 2));
} finally {
  await boss.stop();
  await pool.end();
}
