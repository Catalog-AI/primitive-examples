import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { hash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Queue, QueueEvents, Worker, UnrecoverableError } from "bullmq";
import { Pool } from "pg";
import { createPlanBridge, operationKey } from "../src/bridge.mjs";
import { createPlanWorker } from "../src/bullmq-worker.mjs";
import { createPostgresStore, membership } from "../src/stores/postgres.mjs";
import { recordPlan, relayPlan } from "../src/stores/outbox.mjs";
import { allocate } from "../src/allocation.mjs";
import { createHostedSimulator } from "../sim/hosted-simulator.mjs";
import { syntheticPlan } from "../sim/synthetic.mjs";
import job from "../jobs/plan-allocation.ts";
import { startServices } from "./services.mjs";

const retry = {
  attempts: 20,
  backoff: { type: "fixed", delay: 150 },
  removeOnComplete: false,
};
const scope = { tenantId: "demo", actorId: "planner" };

test(
  "real PostgreSQL 17, BullMQ and Redis 7.4",
  { timeout: 120000 },
  async (t) => {
    const { database, connection, cleanup } = await startServices();
    const pool = new Pool(database);
    t.after(async () => {
      try {
        await pool.end();
      } finally {
        cleanup();
      }
    });
    const store = createPostgresStore(pool);
    const authorize = membership(pool);
    const makeBridge = (options) =>
      createPlanBridge({ store, authorize, ...options });
    await pool.query(
      await readFile(new URL("../schema.sql", import.meta.url), "utf8"),
    );
    await pool.query(
      await readFile(new URL("../outbox.sql", import.meta.url), "utf8"),
    );
    await pool.query(
      "insert into plan_members values ('demo', 'planner'), ('demo', 'other')",
    );
    const one = async (sql, args) => (await pool.query(sql, args)).rows[0];
    const getOp = (key) =>
      one("select * from plan_operations where operation_key=$1", [key]);
    const getReport = (key) =>
      one("select * from allocation_reports where operation_key=$1", [key]);
    async function seed(planId) {
      await pool.query("insert into plan_sources values ('demo', $1, 1, $2)", [
        planId,
        syntheticPlan(),
      ]);
      const actor = { ...scope, planId };
      return {
        actor,
        data: { ...actor, sourceVersion: 1 },
        key: operationKey("demo", planId, 1),
      };
    }
    async function queueFor(s) {
      const queueName = "bridge-" + randomUUID();
      const queue = new Queue(queueName, { connection });
      const events = new QueueEvents(queueName, { connection });
      const workers = [];
      s.after(async () => {
        await Promise.all(workers.map((worker) => worker.close(true)));
        await Promise.all([events.close(), queue.close()]);
      });
      await events.waitUntilReady();
      return {
        queueName,
        queue,
        events,
        start(bridge) {
          const worker = createPlanWorker({
            Worker,
            UnrecoverableError,
            queueName,
            connection,
            bridge,
            workerOptions: { lockDuration: 1000, stalledInterval: 250 },
          });
          workers.push(worker);
          return worker;
        },
      };
    }

    for (const mode of ["thread", "hosted"]) {
      await t.test(
        `two written responses can miss a due report (${mode})`,
        async (s) => {
          const tenantId = "coverage-" + mode;
          const query = await readFile(
            new URL("../coverage.sql", import.meta.url),
            "utf8",
          );
          const check = (due) => one(query, [tenantId, JSON.stringify(due)]);
          const { queue, events, start } = await queueFor(s);
          const sim = createHostedSimulator({ jobs: { [job.name]: job } });
          if (mode === "hosted") sim.loseNextAcks(1);
          const bridge = makeBridge({
            rollout: () => mode,
            hosted: { client: sim.client },
          });
          const actor = { tenantId, actorId: "planner" };
          await pool.query("insert into plan_members values ($1, 'planner')", [
            tenantId,
          ]);
          const due = [];
          // Two hand-calculated plans. Both fill [3,2] then [5,0] at unit costs
          // 54 and 63. The second plan has two extra units of unmet demand.
          for (const extra of [0, 2]) {
            const planId = extra ? "second" : "first";
            const key = operationKey(tenantId, planId, 1);
            const plan = {
              weeks: 2,
              passes: 0,
              warehouses: [{ id: "W", capacity: 5 }],
              skus: [
                { id: "A", priority: 2, demand: [3, 7] },
                { id: "B", priority: 1, demand: [4, 1 + extra] },
              ],
            };
            await pool.query(
              "insert into plan_sources values ($1, $2, 1, $3)",
              [tenantId, planId, plan],
            );
            due.push({
              plan_id: planId,
              source_version: 1,
              expected: {
                v: 1,
                operationKey: key,
                inputDigest: hash(
                  "sha256",
                  JSON.stringify({ v: 1, operationKey: key, ...plan }),
                ),
                totals: {
                  demand: 15 + extra,
                  allocated: 10,
                  unmet: 5 + extra,
                  cost: 558,
                },
                skus: [
                  ["A", 8, 2],
                  ["B", 2, 3 + extra],
                ],
                checksum:
                  "d2166858eba93638ad9918babc877b9d3703292adaacadc23065f5870a672cf4",
              },
            });
          }
          assert.equal((await check(due)).no_operation, 2);
          start(bridge);
          async function deliver(planId, options = retry) {
            const { jobId } = await bridge.requestPlan(
              { ...actor, planId },
              queue,
              options,
            );
            const queued = await queue.getJob(jobId);
            return queued.waitUntilFinished(events, 10_000);
          }
          if (mode === "hosted") {
            // The simulator accepted this run. The app has no receipt yet.
            await assert.rejects(
              deliver("first", { ...retry, attempts: 1 }),
              /submit_unknown/,
            );
            assert.equal(sim.runCount(), 1);
            assert.equal((await check(due)).no_report, 1);
          }
          const first = await deliver("first");
          const again = await deliver("first");
          assert.equal(first.status, "written");
          assert.equal(first.written, true);
          assert.equal(again.status, "written");
          assert.equal(again.duplicate, true);
          const partial = await check(due);
          assert.deepEqual(partial, {
            due: 2,
            complete: false,
            invalid: 0,
            no_operation: 1,
            no_report: 0,
            mismatch: 0,
            matched: 1,
          });
          assert.equal(sim.runCount(), mode === "hosted" ? 1 : 0);
          // A separate, authorized delivery for the missing plan.
          assert.equal((await deliver("second")).written, true);
          const full = await check(due);
          assert.deepEqual(full, {
            ...partial,
            complete: true,
            no_operation: 0,
            matched: 2,
          });
          assert.equal((await check([])).complete, false);
          assert.equal(sim.runCount(), mode === "hosted" ? 2 : 0);
          assert.equal(sim.counters.createCalls, mode === "hosted" ? 3 : 0);
          assert.equal((await check([due[0], due[0]])).invalid, 2);
          assert.equal((await check([{}])).invalid, 1);
          const wrongTenant = await one(query, ["empty", JSON.stringify(due)]);
          assert.equal(wrongTenant.no_operation, 2);
          assert.equal(wrongTenant.complete, false);
          assert.equal(
            (await check([{ ...due[0], source_version: 2 }])).no_operation,
            1,
          );
          const changed = structuredClone(due);
          changed[1].expected.totals.cost++;
          const mismatch = await check(changed);
          assert.equal(mismatch.mismatch, 1);
          assert.equal(mismatch.complete, false);
          s.diagnostic(
            JSON.stringify({
              mode,
              partial,
              full,
              simulatedRuns: sim.runCount(),
            }),
          );
        },
      );
    }

    await t.test(
      "a committed outbox request survives lost Redis acknowledgement without changing source versions",
      async (s) => {
        const { queue, events, start } = await queueFor(s);
        const bridge = makeBridge();
        const actor = { ...scope, planId: "outbox" };
        const relay = () => relayPlan(pool, bridge, queue);
        const record = async (commit = true) => {
          const tx = await pool.connect();
          try {
            await tx.query("begin");
            await tx.query(
              "insert into plan_sources values ('demo','outbox',1,$1) on conflict do nothing",
              [syntheticPlan()],
            );
            const intent = await recordPlan(tx, actor, authorize);
            await tx.query(commit ? "commit" : "rollback");
            return intent;
          } catch (error) {
            await tx.query("rollback").catch(() => {});
            throw error;
          } finally {
            tx.release();
          }
        };
        await record(false);
        assert.equal(await store.currentSource("demo", "outbox"), null);
        assert.equal(await relay(), null);

        const { requestId, operationKey: key } = await record();
        await assert.rejects(
          relayPlan(pool, bridge, {
            async add(...args) {
              await queue.add(...args);
              throw new Error("lost acknowledgement");
            },
          }),
          { code: "dispatch_unknown" },
        );
        const [queued] = await queue.getWaiting();
        assert.deepEqual(queued.data, { ...actor, sourceVersion: 1 });
        assert.equal(await relay(), null);
        await pool.query("update plan_outbox set due_at=now() where id=$1", [
          requestId,
        ]);
        // Redis accepts the retry, but its reply reaches a relay that
        // has already lost its claim. Simulate expiry without sleeping.
        await assert.rejects(
          relayPlan(pool, bridge, {
            async add(...args) {
              const delivery = await queue.add(...args);
              await pool.query(
                "update plan_outbox set due_at=now() where id=$1",
                [requestId],
              );
              return delivery;
            },
          }),
          { code: "dispatch_claim_lost" },
        );
        const deliveries = await Promise.all([relay(), relay()]);
        assert.deepEqual(deliveries.filter(Boolean), [
          { requestId, state: "queued", jobId: queued.id },
        ]);
        assert.equal(await queue.getWaitingCount(), 1);
        const finished = queued.waitUntilFinished(events, 15_000);
        start(bridge);
        assert.equal((await finished).written, true);
        assert.equal((await getOp(key)).state, "written");

        await record();
        await pool.query(
          "update plan_sources set source_version=2 where tenant_id='demo' and plan_id='outbox'",
        );
        assert.equal((await relay()).state, "superseded");
        assert.equal(await getOp(operationKey("demo", "outbox", 2)), undefined);

        const next = await record();
        const revoked = makeBridge({ authorize: async () => false });
        assert.deepEqual(await relayPlan(pool, revoked, queue), {
          requestId: next.requestId,
          state: "forbidden",
          jobId: null,
        });
        assert.equal(await getOp(next.operationKey), undefined);
        assert.equal(await relay(), null);
      },
    );

    await t.test(
      "a restored planner can enqueue again while a denial still owns the lock",
      async (s) => {
        const { actor, key } = await seed("restored");
        const { queueName, queue } = await queueFor(s);
        // Hold the Redis lock after the processor decides, without a race
        // against a completion event or another worker.
        const worker = new Worker(queueName, null, {
          connection,
          autorun: false,
        });
        s.after(() => worker.close());
        const grant = () =>
          pool.query(
            "insert into plan_members values ('demo', 'planner') on conflict do nothing",
          );
        s.after(grant);
        const bridge = makeBridge();
        async function request() {
          const tx = await pool.connect();
          try {
            await tx.query("begin");
            await recordPlan(tx, actor, authorize);
            await tx.query("commit");
          } catch (error) {
            await tx.query("rollback");
            throw error;
          } finally {
            tx.release();
          }
          return relayPlan(pool, bridge, queue);
        }

        const first = await request();
        const job = await worker.getNextJob("first", { block: false });
        assert.equal(job.id, first.jobId);
        const revokeAtWrite = makeBridge({
          store: {
            ...store,
            async finish(...args) {
              await pool.query(
                "delete from plan_members where tenant_id='demo' and actor_id='planner'",
              );
              return store.finish(...args);
            },
          },
        });
        const denied = await revokeAtWrite.processPlanJob(job.data);
        assert.deepEqual(denied, { status: "forbidden" });
        assert.equal(await getReport(key), undefined);
        const staged = (await getOp(key)).staged_output;
        assert.ok(staged);
        await assert.rejects(request(), { code: "forbidden" });

        await grant();
        const second = await request();
        assert.equal(await job.getState(), "active");
        assert.notEqual(second.requestId, first.requestId);
        assert.notEqual(second.jobId, first.jobId);
        await job.moveToCompleted(denied, "first", false);

        const next = await worker.getNextJob("second", { block: false });
        assert.equal(next.id, second.jobId);
        assert.deepEqual(next.data, job.data);
        const resume = makeBridge({ executors: {} });
        const result = await resume.processPlanJob(next.data);
        await next.moveToCompleted(result, "second", false);
        assert.equal(result.written, true);
        assert.deepEqual((await getReport(key)).output, staged);
        assert.equal(await queue.getWaitingCount(), 0);
      },
    );

    await t.test(
      "terminate a real worker after staging, recover automatically from the expired lease",
      async (s) => {
        const { actor, data, key } = await seed("crash");
        const { queue, queueName, events, start } = await queueFor(s);
        const producer = makeBridge();
        const { jobId } = await producer.requestPlan(actor, queue, retry);
        assert.equal(
          (await producer.requestPlan(actor, queue, retry)).jobId,
          jobId,
        );
        assert.equal(await queue.getWaitingCount(), 1);
        const queued = await queue.getJob(jobId);
        assert.deepEqual(queued.data, data);
        const child = fork(
          new URL("interrupted-worker.mjs", import.meta.url),
          [],
          {
            env: { PATH: process.env.PATH },
            timeout: 15_000,
          },
        );
        s.after(() => {
          if (child.exitCode === null) child.kill();
        });
        const stopped = once(child, "exit");
        child.send({ database, connection, queueName });
        assert.deepEqual(await stopped, [86, null]);
        const saved = await getOp(key);
        assert.ok(saved.lease_id);
        assert.equal(saved.state, "pending");
        assert.deepEqual(
          saved.staged_output,
          allocate({ v: 1, operationKey: key, ...syntheticPlan() }),
        );
        assert.equal(await getReport(key), undefined);

        // A redeploy changes rollout and removes both executors. Only the durable
        // checkpoint can satisfy this job, and the old mode must survive.
        start(makeBridge({ rollout: () => "hosted", executors: {} }));
        const result = await queued.waitUntilFinished(events, 15_000);
        assert.deepEqual(result, {
          status: "written",
          operationKey: key,
          mode: "thread",
          written: true,
        });
        assert.deepEqual((await getReport(key)).output, saved.staged_output);
        assert.equal((await getOp(key)).staged_output, null);
        assert.equal((await producer.processPlanJob(data)).duplicate, true);
      },
    );

    await t.test(
      "lost receipt and exhausted BullMQ polling, operator retry after rollback",
      async (s) => {
        const { actor, key } = await seed("poll");
        const { queue, events, start } = await queueFor(s);
        const sim = createHostedSimulator({
          jobs: { [job.name]: job },
          autoRun: false,
        });
        sim.loseNextAcks(1);
        let mode = "hosted";
        const bridge = makeBridge({
          rollout: () => mode,
          hosted: { client: sim.client },
        });
        const { jobId } = await bridge.requestPlan(actor, queue, {
          ...retry,
          attempts: 2,
        });
        const queued = await queue.getJob(jobId);
        start(bridge);
        await assert.rejects(
          queued.waitUntilFinished(events, 10_000),
          /remote_pending/,
        );
        const op = await getOp(key);
        assert.ok(op.remote_run_id);
        assert.equal(op.state, "pending");
        assert.equal(sim.runCount(), 1);
        assert.equal(sim.counters.createCalls, 2);
        mode = "thread";
        sim.release();
        await sim.settle();
        await queued.retry("failed", {
          resetAttemptsMade: true,
          resetAttemptsStarted: true,
        });
        assert.equal(
          (await queued.waitUntilFinished(events, 10_000)).mode,
          "hosted",
        );
        assert.equal((await getReport(key)).mode, "hosted");
        assert.equal(sim.counters.createCalls, 2);
      },
    );

    await t.test(
      "a revoked request cannot absorb another actor or a later reauthorization",
      async (s) => {
        const restore = () =>
          pool.query(
            "insert into plan_members values ('demo', 'planner') on conflict do nothing",
          );
        s.after(restore);
        const { queue, events, start } = await queueFor(s);
        const bridge = makeBridge();
        const { actor, key } = await seed("actor");
        const again = await seed("again");
        const request = async (a) => {
          const { jobId, operationKey: op } = await bridge.requestPlan(
            a,
            queue,
            retry,
          );
          assert.equal(op, operationKey("demo", a.planId, 1));
          return queue.getJob(jobId);
        };
        const before = await request(actor);
        const denied = await request(again.actor);
        await pool.query("delete from plan_members where actor_id='planner'");
        const other = await request({ ...actor, actorId: "other" });
        assert.notEqual(before.id, other.id);
        start(bridge);
        const wait = (j) => j.waitUntilFinished(events, 10_000);
        assert.deepEqual(await wait(before), { status: "forbidden" });
        assert.deepEqual(await wait(denied), { status: "forbidden" });
        assert.equal((await wait(other)).written, true);
        assert.ok(await getReport(key));
        assert.equal(await getReport(again.key), undefined);
        await assert.rejects(request(again.actor), { code: "forbidden" });
        await restore();
        const next = await request(again.actor);
        assert.notEqual(next.id, denied.id);
        assert.equal((await wait(next)).written, true);
        assert.equal((await wait(await request(again.actor))).duplicate, true);
        assert.equal(await denied.isCompleted(), true);
      },
    );

    await t.test(
      "a retained queue failure allows a new delivery to recover the same run",
      async (s) => {
        const { actor, key } = await seed("retained");
        const { queue, events, start } = await queueFor(s);
        const sim = createHostedSimulator({ jobs: { [job.name]: job } });
        sim.loseNextAcks(1);
        let mode = "hosted";
        const bridge = makeBridge({
          rollout: () => mode,
          hosted: { client: sim.client },
        });
        const first = await bridge.requestPlan(actor, queue, {
          ...retry,
          attempts: 1,
        });
        const failed = await queue.getJob(first.jobId);
        start(bridge);
        await assert.rejects(
          failed.waitUntilFinished(events, 10_000),
          /submit_unknown/,
        );
        await sim.settle();
        mode = "thread";
        const next = await bridge.requestPlan(actor, queue, retry);
        assert.equal(next.operationKey, key);
        assert.notEqual(next.jobId, failed.id);
        const queued = await queue.getJob(next.jobId);
        assert.equal(
          (await queued.waitUntilFinished(events, 10_000)).mode,
          "hosted",
        );
        assert.equal(await failed.isFailed(), true);
        assert.equal((await getOp(key)).submit_attempts, 2);
        assert.equal(sim.runCount(), 1);
        assert.equal((await getReport(key)).mode, "hosted");
      },
    );

    await t.test(
      "a 429 after a lost reply stops BullMQ and holds the same operation across rollback",
      async (s) => {
        const { actor, key } = await seed("submit-paused");
        const { queue, events, start } = await queueFor(s);
        const sim = createHostedSimulator({ jobs: { [job.name]: job } });
        sim.loseNextAcks(1);
        const create = sim.client.runs.create;
        let calls = 0;
        sim.client.runs.create = async (...args) => {
          if (++calls === 1) return create(...args);
          throw Object.assign(new Error("private-provider-text"), {
            status: 429,
          });
        };
        let mode = "hosted";
        const bridge = makeBridge({
          rollout: () => mode,
          hosted: { client: sim.client },
        });
        start(bridge);
        async function deliver() {
          const { jobId } = await bridge.requestPlan(actor, queue, retry);
          const queued = await queue.getJob(jobId);
          await assert.rejects(
            queued.waitUntilFinished(events, 10_000),
            /submit_paused_429/,
          );
          const failed = await queue.getJob(jobId);
          assert.equal(failed.failedReason, "submit_paused_429");
          assert.doesNotMatch(
            JSON.stringify(failed.stacktrace),
            /private-provider-text/,
          );
          return failed.attemptsMade;
        }
        assert.equal(await deliver(), 2);
        await sim.settle();
        mode = "thread";
        assert.equal(await deliver(), 1);
        const row = await getOp(key);
        assert.equal(row.state, "blocked");
        assert.equal(row.error_code, "submit_paused_429");
        assert.equal(row.submit_attempts, 2);
        assert.equal(row.remote_run_id, null);
        assert(row.hosted_target);
        assert.equal(calls, 2);
        assert.equal(sim.runCount(), 1);
        assert.equal(await getReport(key), undefined);
      },
    );

    await t.test(
      "BullMQ receives only a safe error code on unexpected failure",
      async (s) => {
        const { actor } = await seed("redaction");
        const { queue, events, start } = await queueFor(s);
        const { jobId } = await makeBridge().requestPlan(actor, queue, {
          ...retry,
          attempts: 1,
        });
        const queued = await queue.getJob(jobId);
        start(
          makeBridge({
            authorize: async () => {
              throw new Error("private-database-detail");
            },
          }),
        );
        await assert.rejects(
          queued.waitUntilFinished(events, 10_000),
          /bridge_unavailable/,
        );
        const failed = await queue.getJob(jobId);
        assert.equal(failed.failedReason, "bridge_unavailable");
        assert.doesNotMatch(
          JSON.stringify(failed.stacktrace),
          /private-database-detail/,
        );
      },
    );

    await t.test(
      "a replacement worker cannot expand an interrupted submission budget",
      async () => {
        const { key, data } = await seed("limit");
        const sim = createHostedSimulator({ jobs: { [job.name]: job } });
        const started = Promise.withResolvers();
        const finish = Promise.withResolvers();
        const create = sim.client.runs.create;
        sim.client.runs.create = async () => {
          started.resolve();
          await finish.promise;
          throw new Error("lost response");
        };
        const options = {
          rollout: () => "hosted",
          hosted: { client: sim.client, compare: false },
        };
        const pending = makeBridge({
          ...options,
          maxSubmitAttempts: 1,
        }).processPlanJob(data);
        await started.promise;
        try {
          // Simulate a dead worker. It spent the attempt but has no receipt.
          const row = await getOp(key);
          assert.equal(row.submit_attempts, 1);
          assert.equal(row.state, "pending");
          await pool.query(
            "update plan_operations set lease_until=now()-interval '1 second' where operation_key=$1",
            [key],
          );
          sim.client.runs.create = create;
          await assert.rejects(makeBridge(options).processPlanJob(data), {
            code: "submit_unconfirmed",
          });
          assert.equal(sim.counters.createCalls, 0);
          assert.equal((await getOp(key)).submit_limit, 1);
          assert.equal((await getOp(key)).state, "blocked");
          assert.equal(await getReport(key), undefined);
        } finally {
          finish.resolve();
          await assert.rejects(pending, { code: "lease_lost" });
        }
      },
    );

    await t.test(
      "legacy submissions without a saved limit use a receipt or stay on hold",
      async () => {
        for (const lost of [false, true]) {
          const { data, key } = await seed(lost ? "old-lost" : "old-known");
          const sim = createHostedSimulator({
            jobs: { [job.name]: job },
            autoRun: false,
          });
          if (lost) sim.loseNextAcks(1);
          const bridge = makeBridge({
            rollout: () => "hosted",
            hosted: { client: sim.client, compare: false },
          });
          await assert.rejects(bridge.processPlanJob(data), {
            code: lost ? "submit_unknown" : "remote_pending",
          });
          // A nullable column added to an existing table starts out empty.
          await pool.query(
            "update plan_operations set submit_limit=null where operation_key=$1",
            [key],
          );
          sim.release();
          await sim.settle();
          if (lost) {
            await assert.rejects(bridge.processPlanJob(data), {
              code: "submit_unconfirmed",
            });
            assert.equal((await getOp(key)).state, "blocked");
            assert.equal(await getReport(key), undefined);
          } else {
            assert.equal((await bridge.processPlanJob(data)).written, true);
            assert.ok(await getReport(key));
          }
          assert.equal(sim.counters.createCalls, 1);
        }
      },
    );

    await t.test(
      "late hosted response cannot overwrite a replacement lease or switch to thread",
      async () => {
        const { key, data } = await seed("lease");
        const sim = createHostedSimulator({
          jobs: { [job.name]: job },
          autoRun: false,
        });
        const create = sim.client.runs.create;
        const paused = Promise.withResolvers();
        const resume = Promise.withResolvers();
        sim.client.runs.create = async (...args) => {
          const receipt = await create(...args);
          paused.resolve();
          await resume.promise;
          return receipt;
        };
        const first = makeBridge({
          rollout: () => "hosted",
          hosted: { client: sim.client, compare: false },
        });
        const attempt = first.processPlanJob(data);
        await paused.promise;
        const next = makeBridge({
          hosted: { client: sim.client },
          executors: {},
        });
        await assert.rejects(next.processPlanJob(data), {
          code: "operation_busy",
        });
        await pool.query(
          "update plan_operations set lease_until=now()-interval '1 second' where operation_key=$1",
          [key],
        );
        sim.client.runs.create = create;
        sim.release();
        await sim.settle();
        assert.equal((await next.processPlanJob(data)).mode, "hosted");
        resume.resolve();
        await assert.rejects(attempt, { code: "lease_lost" });
        assert.equal(sim.runCount(), 1);
        assert.equal((await getOp(key)).state, "written");
      },
    );

    await t.test(
      "the membership check holds a row lock through publication",
      async () => {
        const { data } = await seed("lock");
        let locked = false;
        const guarded = async (tenant, actor, context) => {
          const ok = await authorize(tenant, actor, context);
          if (context.transaction) {
            await assert.rejects(
              pool.query(
                "select * from plan_members where tenant_id=$1 and actor_id=$2 for update nowait",
                [tenant, actor],
              ),
              { code: "55P03" },
            );
            locked = true;
          }
          return ok;
        };
        assert.equal(
          (await makeBridge({ authorize: guarded }).processPlanJob(data))
            .written,
          true,
        );
        assert.equal(locked, true);
      },
    );

    await t.test(
      "an unexpected accepted version stays visible after rollback and redelivery",
      async () => {
        const { data, key } = await seed("wrong-version");
        const sim = createHostedSimulator({
          jobs: { [job.name]: job },
          autoRun: false,
        });
        const expectedVersionId = "ver_" + "1".repeat(32);
        for (const mode of ["hosted", "thread"]) {
          const bridge = makeBridge({
            rollout: () => mode,
            hosted: { client: sim.client, expectedVersionId },
          });
          await assert.rejects(bridge.processPlanJob(data), {
            code: "unexpected_job_version",
          });
          const op = await getOp(key);
          assert.equal(op.state, "failed");
          assert.equal(op.error_code, "unexpected_job_version");
          assert.ok(op.remote_run_id);
          assert.equal(op.expected_version_id, expectedVersionId);
          assert.equal(op.remote_version_id, "ver_" + "0".repeat(32));
          assert.equal(await getReport(key), undefined);
        }
        assert.equal(sim.counters.createCalls, 1);
      },
    );

    await t.test(
      "a receipt already held by a different tenant cannot be attached",
      async () => {
        const { data, key } = await seed("foreign");
        const sim = createHostedSimulator({
          jobs: { [job.name]: job },
          autoRun: false,
        });
        const bridge = makeBridge({
          rollout: () => "hosted",
          hosted: { client: sim.client },
        });
        await assert.rejects(bridge.processPlanJob(data), {
          code: "remote_pending",
        });
        const held = await sim.client.runs.get(
          (await getOp(key)).remote_run_id,
        );
        sim.client.runs.create = async () => held;
        await pool.query(
          "insert into plan_members values ('second', 'planner')",
        );
        await pool.query(
          "insert into plan_sources values ('second', 'foreign', 1, $1)",
          [syntheticPlan()],
        );
        await assert.rejects(
          bridge.processPlanJob({ ...data, tenantId: "second" }),
          { code: "scope_mismatch" },
        );
        const second = operationKey("second", "foreign", 1);
        assert.equal((await getOp(second)).remote_run_id, null);
        assert.equal(await getReport(second), undefined);
      },
    );

    await t.test(
      "revoked membership cannot publish, another authorized actor can resume",
      async (s) => {
        s.after(() =>
          pool.query(
            "insert into plan_members values ('demo', 'planner') on conflict do nothing",
          ),
        );
        const { data, key } = await seed("membership");
        const revoke = {
          ...store,
          async finish(...args) {
            await pool.query(
              "delete from plan_members where tenant_id='demo' and actor_id='planner'",
            );
            return store.finish(...args);
          },
        };
        assert.deepEqual(
          await makeBridge({ store: revoke }).processPlanJob(data),
          { status: "forbidden" },
        );
        assert.equal(await getReport(key), undefined);
        assert.ok((await getOp(key)).staged_output);
        const next = makeBridge({ executors: {} });
        assert.equal(
          (await next.processPlanJob({ ...data, actorId: "other" })).written,
          true,
        );
      },
    );

    await t.test(
      "a late hosted result cannot replace a newer thread report on redelivery",
      async (s) => {
        const { data, key } = await seed("overlap");
        const sim = createHostedSimulator({
          jobs: { [job.name]: job },
          autoRun: false,
        });
        const hosted = { client: sim.client };
        const first = makeBridge({ rollout: () => "hosted", hosted });
        await assert.rejects(first.processPlanJob(data), {
          code: "remote_pending",
        });
        const runId = (await getOp(key)).remote_run_id;
        assert.ok(runId);

        const plan = syntheticPlan({ seed: 43 });
        await pool.query(
          "update plan_sources set source_version=2, plan=$2 where tenant_id='demo' and plan_id=$1",
          [data.planId, plan],
        );
        const next = makeBridge({ hosted });
        const v2 = operationKey(data.tenantId, data.planId, 2);
        await next.processPlanJob({ ...data, sourceVersion: 2 });
        const current = await getReport(v2);
        assert.equal(current.mode, "thread");
        assert.deepEqual(
          current.output,
          allocate({ v: 1, operationKey: v2, ...plan }),
        );
        assert.equal((await getOp(key)).state, "pending");

        sim.release();
        await sim.settle();
        const late = await sim.client.runs.get(runId);
        assert.equal(late.status, "succeeded");
        assert.notDeepEqual(late.output.totals, current.output.totals);

        // Redelivery can reject the old source before contacting the service.
        const identity = s.mock.method(sim.client, "me");
        const poll = s.mock.method(sim.client.runs, "get");
        assert.deepEqual(await next.processPlanJob(data), {
          status: "superseded",
          operationKey: key,
        });
        assert.equal(identity.mock.callCount(), 0);
        assert.equal(poll.mock.callCount(), 0);
        assert.equal(sim.counters.createCalls, 1);
        const old = await getOp(key);
        assert.equal(old.state, "superseded");
        assert.equal(old.remote_run_id, runId);
        assert.equal(await getReport(key), undefined);
        assert.equal((await getOp(v2)).state, "written");
        assert.deepEqual(await getReport(v2), current);
      },
    );

    await t.test(
      "source drift with and without a version bump is checked under the final lock",
      async () => {
        for (const bump of [0, 1]) {
          const { data, key } = await seed("edit" + bump);
          const change = {
            ...store,
            async finish(...args) {
              await pool.query(
                "update plan_sources set source_version=source_version+$2, plan=$3 where tenant_id='demo' and plan_id=$1",
                [data.planId, bump, syntheticPlan({ seed: 43 })],
              );
              return store.finish(...args);
            },
          };
          const attempt = makeBridge({ store: change }).processPlanJob(data);
          if (bump) assert.equal((await attempt).status, "superseded");
          else
            await assert.rejects(attempt, {
              code: "source_changed_without_version",
            });
          assert.equal(await getReport(key), undefined);
        }
      },
    );

    await t.test(
      "interruption after inserting output rolls back both writes, then reuses the staged report",
      async () => {
        const { data, key } = await seed("rollback");
        await pool.query(
          "alter table plan_operations add constraint interrupt check (plan_id <> 'rollback' or state <> 'written')",
        );
        await assert.rejects(makeBridge().processPlanJob(data), {
          code: "23514",
        });
        assert.equal(await getReport(key), undefined);
        assert.ok((await getOp(key)).staged_output);
        await pool.query(
          "alter table plan_operations drop constraint interrupt",
        );
        assert.equal(
          (await makeBridge({ executors: {} }).processPlanJob(data)).written,
          true,
        );
      },
    );
  },
);
