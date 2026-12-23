import "reflect-metadata";
import { Module, type INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { InMemoryLockStore, LocksEvents, LocksModule, LocksStorage, ManualLockClock } from "@nestjs/locks";
import { ScheduleModule, SchedulerRegistry } from "@nestjs/schedule";
import { Jobs } from "@primitivesystemsdev/sdk";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { Worker } from "node:worker_threads";
import { schema, ShiftSchedule } from "./schedule.js";

test("Nest hands off a shift after a lost reply without automatically resubmitting", async t => {
  const dir = mkdtempSync(join(tmpdir(), "nest-shift-"));
  const file = join(dir, "plans.sqlite");
  const db = new DatabaseSync(file);
  db.exec(schema);
  const key = "shift:2026-10-12:revision-1";
  db.prepare(`INSERT INTO plans VALUES (
    ?, 'ws_demo', 'prj_demo', 'development', 'ver_1', 160, 720, 'approved', NULL
  )`).run(key);
  const plan = () => db.prepare("SELECT state, runId FROM plans WHERE requestKey = ?").get(key)!;

  // Exercise the real SDK. Intercept all traffic before any socket opens.
  const jobs = new Jobs({ baseUrl: "http://127.0.0.1:8080", apiKey: "fixture", retries: 0 });
  const receipt = { id: "run_demo", versionId: "ver_1", job: "shift-risk", status: "queued" };
  const requests: { key: string | null; body: { input: unknown } }[] = [];
  const claimsAtSend: unknown[] = [];
  let activeVersionId = "ver_1";
  let environment = "development";
  let output: unknown;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    switch (init.method + " " + new URL(url).pathname) {
      case "GET /v1/me":
        return Response.json({
          workspaceId: "ws_demo", projectId: "prj_demo", environment, scopes: ["read", "run"],
        });
      case "GET /v1/jobs": return Response.json({ items: [{ name: receipt.job, activeVersionId }] });
      case "POST /v1/jobs/shift-risk/runs": {
        // Observe every POST from another connection, even if the SDK catches an error.
        claimsAtSend.push(plan().state);
        const body = JSON.parse(String(init.body));
        requests.push({ key: new Headers(init.headers).get("idempotency-key"), body });
        if (requests.length === 1) {
          throw new TypeError("Reply lost after acceptance");
        }
        assert.deepEqual(requests[1], requests[0]);
        return Response.json(receipt);
      }
      case "GET /v1/runs/run_demo":
        return Response.json(output ? { ...receipt, status: "succeeded", output } : receipt);
      default: throw Error("Unexpected request");
    }
  });

  const clock = new ManualLockClock();
  const store = new InMemoryLockStore({ clock });
  @Module({})
  class Demo {}
  async function boot() {
    const connection = new DatabaseSync(file);
    const app = await NestFactory.createApplicationContext({
      module: Demo,
      imports: [ScheduleModule.forRoot(), LocksModule.forRoot({ clock })],
      providers: [
        ShiftSchedule,
        { provide: "SHIFT_KEY", useValue: key },
        { provide: Jobs, useValue: jobs },
        { provide: DatabaseSync, useValue: connection },
        {
          provide: InMemoryLockStore, inject: [LocksStorage],
          useFactory(storage: LocksStorage) {
            storage.registerSource(store);
            return store;
          },
        },
      ],
    }, { logger: false, abortOnError: false });
    return { app, async stop() { await app.close(); connection.close(); } };
  }
  const tick = (app: INestApplicationContext) =>
    app.get(SchedulerRegistry).getCronJob("shift").fireOnTick();
  const owner = () => {
    const lease = store.peek("packing:shift:owner");
    assert.ok(lease, "Expected one Nest scheduler to hold the lease");
    return lease.owner;
  };
  const first = await boot();
  const second = await boot();
  const skips: string[] = [];
  second.app.get(LocksEvents).jobSkips$.subscribe(event => skips.push(event.reason));
  let stopped = false;
  try {
    // A caller could still roll back an outer transaction after sending the job.
    const connection = first.app.get(DatabaseSync);
    connection.exec("BEGIN");
    try {
      await tick(first.app);
    } finally {
      connection.exec("ROLLBACK");
    }
    assert.deepEqual(claimsAtSend, [], "A rollback must never erase a submitted claim");
    assert.equal(plan().state, "approved");

    await tick(first.app);
    assert.deepEqual(claimsAtSend, ["uncertain"]);
    const firstOwner = owner();
    assert.equal(plan().state, "uncertain");
    assert.deepEqual(requests, [{ key, body: { input: { orders: 160, minutes: 720 } } }]);
    await tick(second.app);
    assert.deepEqual(skips, ["ownership-unavailable"]);
    await first.stop();
    stopped = true;

    await tick(second.app);
    assert.deepEqual(skips, ["ownership-unavailable", "ownership-unavailable"]);
    await clock.advance("2s"); // Move past Nest's shutdown grace period.
    await tick(second.app);
    assert.notEqual(owner(), firstOwner);
    assert.equal(skips.length, 2);
    assert.equal(requests.length, 1);
    assert.equal(plan().runId, null);

    assert.throws(() => db.prepare("UPDATE plans SET orders = 200 WHERE requestKey = ?").run(key),
      /Approve a new revision/);

    // Explicitly allow starting this exact calculation if the first call never arrived.
    db.prepare("UPDATE plans SET state = 'approved' WHERE requestKey = ? AND state = 'uncertain'").run(key);
    environment = "production";
    await tick(second.app);
    assert.equal(requests.length, 1);
    assert.equal(plan().state, "approved");
    environment = "development";
    activeVersionId = "ver_2";
    await tick(second.app);
    assert.equal(requests.length, 1);
    assert.equal(plan().state, "approved");
    activeVersionId = "ver_1";
    await tick(second.app);
    assert.equal(plan().state, "saved");
    assert.equal(plan().runId, receipt.id);
    await tick(second.app);
    assert.equal(requests.length, 2);
    assert.deepEqual(claimsAtSend, ["uncertain", "uncertain"]);
    assert.deepEqual(requests[1], requests[0]);

    // The scheduler handed off a receipt. The queued work is still outstanding.
    const id = String(plan().runId);
    assert.equal((await jobs.runs.get(id)).status, "queued");
    const worker = new Worker(new URL("./worker.js", import.meta.url), {
      workerData: { input: requests[0].body.input, runId: id }, env: {},
    });
    const [message, exit] = await Promise.all([once(worker, "message"), once(worker, "exit")]);
    assert.deepEqual(exit, [0]);
    [output] = message;
    const run = await jobs.runs.get(id);
    assert.equal(run.id, id);
    assert.equal(run.status, "succeeded");
    assert.deepEqual(run.output, { shifts: 10_000, late: 4915 });
  } finally {
    if (!stopped) await first.stop();
    await second.stop();
    db.close();
    rmSync(dir, { recursive: true });
  }
});
