// Run only against a clean, reviewed template with the example applied.
// Always provision a disposable loopback cluster, never use DATABASE_URL.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { loadStore } from "./load-store.mjs";

process.env.LC_ALL = "C";
const app = resolve(process.argv[2]);
const load = createRequire(join(app, "package.json"));
const { PrismaClient } = load("@prisma/client");
const PgBoss = load("pg-boss");
const adapter = readFileSync(join(app, "src/forecast/hosted.ts"), "utf8");
const localOnly = adapter === readFileSync(new URL("../wasp/disabled.ts", import.meta.url), "utf8");
if (!localOnly && adapter !== readFileSync(new URL("../hosted.ts", import.meta.url), "utf8")) {
  throw new Error("Use a fresh example with the original adapter.");
}
const store = await loadStore(app);
const dir = mkdtempSync(join(tmpdir(), "forecast-"));
const cluster = join(dir, "pg");
const pg = (...args) => execFileSync("pg_ctl", ["-D", cluster, "-w", ...args]);
const password = randomBytes(24).toString("hex");
const connection = createServer().listen(0, "127.0.0.1");
await once(connection, "listening");
const { port } = connection.address();
connection.close();
const url = `postgresql://tester:${password}@127.0.0.1:${port}/postgres`;
let mock;
let started = false;
try {
  writeFileSync(join(dir, "password"), password, { mode: 0o600 });
  execFileSync("initdb", [
    "-D",
    cluster,
    "-U",
    "tester",
    "--auth=scram-sha-256",
    "--pwfile=" + join(dir, "password"),
    "--encoding=UTF8",
    "--locale=C",
  ]);
  writeFileSync(
    join(cluster, "postgresql.auto.conf"),
    `listen_addresses = '127.0.0.1'\nunix_socket_directories = ''\nport = ${port}\n`,
  );
  try {
    pg("start", "-l", join(dir, "postgres.log"));
  } catch {
    throw new Error(readFileSync(join(dir, "postgres.log"), "utf8"));
  }
  started = true;
  execFileSync(
    join(app, "node_modules/.bin/prisma"),
    ["db", "push", "--skip-generate", "--schema=.wasp/out/db/schema.prisma"],
    { cwd: app, env: { PATH: process.env.PATH, HOME: dir, DATABASE_URL: url } },
  );
  if (!localOnly) {
    const { service } = await import("./service.mjs");
    mock = await service();
    Object.assign(process.env, mock.config);
  }
  await check(store);
} finally {
  mock?.close();
  if (started) pg("stop", "-m", "fast");
  rmSync(dir, { recursive: true, force: true });
}

async function check({ authorized, list, request, checkOne }) {
  const connect = () => new PrismaClient({ datasourceUrl: url });
  let client = connect();
  const db = () => ({ User: client.user, ForecastTicket: client.forecastTicket });
  const boss = new PgBoss({ connectionString: url, newJobCheckInterval: 250 });
  await boss.start();
  try {
    const admin = await client.user.create({ data: { isAdmin: true } });
    const other = await client.user.create({ data: { isAdmin: true } });
    assert.equal(await authorized(db(), undefined), false);
    assert.equal(await authorized(db(), { ...admin, isAdmin: false }), false);
    assert.equal(await authorized(db(), admin), true);
    const decisions = await Promise.all([
      request(db(), admin.id, "local"),
      request(db(), admin.id, "local"),
    ]);
    assert.deepEqual(decisions.sort(), ["existing", "queued"]);
    assert.equal(await client.forecastTicket.count(), 1);
    await boss.work("checkForecastJob", async () => checkOne(db()));
    const id = await boss.send("checkForecastJob", {});
    for (let i = 0; i < 100 && (await boss.getJobById(id))?.state !== "completed"; i++) {
      await sleep(100);
    }
    assert.equal((await boss.getJobById(id))?.state, "completed");
    const local = await list(db(), admin.id);
    assert.equal(local.tickets[0].state, "ready");
    assert.deepEqual((await list(db(), other.id)).tickets, []);
    console.log("Local queue completed one ticket after concurrent requests. Owner scope passed.");

    await request(db(), other.id, "local");
    await client.user.update({ where: { id: other.id }, data: { isAdmin: false } });
    assert.equal(await authorized(db(), other), false);
    await checkOne(db());
    const revoked = await client.forecastTicket.findFirstOrThrow({ where: { ownerId: other.id } });
    assert.equal(revoked.state, "stopped");
    assert.equal(revoked.output, null);
    assert.equal(await request(db(), admin.id, "local", revoked.id), "unavailable");
    console.log("Revoked admin and cross-owner recovery denied.");

    assert.equal(local.hostedEnabled, !localOnly);
    if (localOnly) {
      assert.equal(await request(db(), admin.id, "hosted"), "unavailable");
      console.log("Local-only build refused hosted execution.");
      return;
    }
    await request(db(), admin.id, "hosted");
    const ticket = () => client.forecastTicket.findFirstOrThrow({ where: { engine: "hosted" } });
    await Promise.all([checkOne(db()), checkOne(db())]);
    assert.equal(mock.values.posts.length, 1);
    const lost = await ticket();
    assert.equal(lost.runId, null);
    assert.equal(lost.state, "pending");
    await client.$disconnect();
    client = connect();
    await checkOne(db(), lost.dueAt);
    const recovered = await ticket();
    assert.equal(recovered.runId, "run_0");
    assert.equal(mock.values.runs.size, 1);
    assert.deepEqual(mock.values.posts[0], mock.values.posts[1]);
    assert.equal(mock.values.posts[0].key, "forecast:" + lost.id);
    assert.deepEqual(JSON.parse(mock.values.posts[0].body), { input: JSON.parse(lost.snapshot) });
    // Simulate another worker reclaiming the lease while a GET is outstanding.
    mock.values.beforeRead = () =>
      client.forecastTicket.update({
        where: { id: recovered.id },
        data: { lease: "new-claim" },
      });
    await checkOne(db(), recovered.dueAt);
    const reclaimed = await ticket();
    assert.equal(reclaimed.lease, "new-claim");
    assert.equal(reclaimed.output, null);

    // A late response cannot write an admin-only result after permission is revoked.
    mock.values.beforeRead = () =>
      client.user.update({
        where: { id: admin.id },
        data: { isAdmin: false },
      });
    await checkOne(db(), reclaimed.dueAt);
    assert.equal((await ticket()).state, "stopped");
    assert.equal((await ticket()).output, null);
    assert.deepEqual((await list(db(), admin.id)).tickets, []);
    await client.user.update({ where: { id: admin.id }, data: { isAdmin: true } });
    mock.values.beforeRead = undefined;
    process.env.FORECAST_PROJECT_ID = "other";
    assert.equal(await request(db(), admin.id, "hosted", lost.id), "unavailable");
    Object.assign(process.env, mock.config);
    assert.equal(await request(db(), admin.id, "hosted", lost.id), "queued");
    await checkOne(db());
    await checkOne(db());
    const saved = await ticket();
    assert.equal(saved.state, "ready");
    assert.deepEqual(JSON.parse(saved.output), local.tickets[0].forecast);
    assert.equal(mock.values.posts.length, 2);
    assert.equal(mock.values.gets, 3);
    console.log(
      "Lost receipt recovered across a Prisma reconnect. One simulated run, identical forecast.",
    );
  } finally {
    const drained = once(boss, "stopped");
    await boss.stop({ graceful: true, destroy: true });
    await drained;
    await client.$disconnect();
  }
}
