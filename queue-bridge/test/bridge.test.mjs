import { test } from "node:test";
import assert from "node:assert/strict";
import { createPlanBridge, operationKey } from "../src/bridge.mjs";
import { inlineExecutor, threadExecutor } from "../src/executors.mjs";
import { allocate } from "../src/allocation.mjs";
import { createMemoryStore } from "../src/stores/memory.mjs";
import { createHostedSimulator } from "../sim/hosted-simulator.mjs";
import { syntheticPlan } from "../sim/synthetic.mjs";
import job from "../jobs/plan-allocation.ts";

const scope = { tenantId: "tenant-a", planId: "plan-1", actorId: "user-1" };
const data = (v = 1, s = scope) => ({ ...s, sourceVersion: v });

function counted(executor) {
  const e = {
    mode: executor.mode,
    calls: 0,
    compute: (input) => (e.calls++, executor.compute(input)),
  };
  return e;
}

// One "process": a bridge over shared durable state. Building a second one
// over the same store and simulator models a restart.
function setup({
  mode = "hosted",
  autoRun = true,
  sim,
  store,
  allowed = () => true,
  hosted = {},
  leaseMs,
} = {}) {
  store ??= createMemoryStore();
  sim ??= createHostedSimulator({ jobs: { [job.name]: job }, autoRun });
  const rollout = { mode };
  const executors = {
    inline: counted(inlineExecutor),
    thread: counted(threadExecutor()),
  };
  const make = () =>
    createPlanBridge({
      store,
      authorize: async (tenantId, actorId) => allowed(tenantId, actorId),
      rollout: () => rollout.mode,
      executors,
      hosted: {
        client: sim.client,
        pollAttempts: 3,
        pollDelayMs: 0,
        ...hosted,
      },
      leaseMs,
      maxSubmitAttempts: 3,
    });
  store.putSource?.("tenant-a", "plan-1", 1, syntheticPlan());
  return { store, sim, rollout, executors, bridge: make(), restart: make };
}

const key = operationKey("tenant-a", "plan-1", 1);

test("the same logical operation keeps one key across modes; tenants never share keys", () => {
  assert.match(key, /^qb-v1-[0-9a-f]{48}$/);
  assert.equal(operationKey("tenant-a", "plan-1", 1), key);
  assert.notEqual(operationKey("tenant-b", "plan-1", 1), key);
  assert.notEqual(operationKey("tenant-a", "plan-1", 2), key);
});

test("all three paths write the same report once", async () => {
  const outputs = [];
  for (const mode of ["inline", "thread", "hosted"]) {
    const { bridge, store } = setup({ mode });
    const r = await bridge.processPlanJob(data());
    assert.deepEqual(r, {
      status: "written",
      operationKey: key,
      mode,
      written: true,
    });
    assert.equal(store.reports().length, 1);
    outputs.push(store.reports()[0].output);
  }
  assert.deepEqual(outputs[1], outputs[0]);
  assert.deepEqual(outputs[2], outputs[0]);
});

test("lost acknowledgement, restart and redelivery reuse one hosted run", async () => {
  const { bridge, restart, sim, store } = setup();
  sim.loseNextAcks(1);
  await assert.rejects(
    bridge.processPlanJob(data()),
    (e) => e.code === "submit_unknown" && !e.permanent,
  );
  assert.equal(sim.runCount(), 1, "the lost request was accepted");
  assert.equal(store.operation(key).remoteRunId, null);

  const after = restart(); // new process, same database
  const r = await after.processPlanJob(data()); // queue redelivery
  assert.equal(r.status, "written");
  assert.equal(sim.counters.createCalls, 2);
  assert.equal(sim.runCount(), 1, "no second run");
  assert.equal(sim.counters.runsStarted, 1);

  const again = await after.processPlanJob(data()); // late duplicate delivery
  assert.deepEqual(again, {
    status: "written",
    operationKey: key,
    duplicate: true,
  });
  assert.equal(sim.counters.createCalls, 2);
  assert.equal(store.reports().length, 1);
});

test("pending hosted work is resumed by run ID without resubmitting", async () => {
  const { bridge, sim } = setup({ autoRun: false });
  await assert.rejects(
    bridge.processPlanJob(data()),
    (e) => e.code === "remote_pending",
  );
  await assert.rejects(
    bridge.processPlanJob(data()),
    (e) => e.code === "remote_pending",
  );
  assert.equal(sim.counters.createCalls, 1, "polling never calls create again");
  sim.release();
  await sim.settle();
  assert.equal((await bridge.processPlanJob(data())).status, "written");
});

test("rollback to threads never abandons or resubmits accepted hosted work", async () => {
  const { bridge, sim, rollout, executors, store } = setup({
    autoRun: false,
    hosted: { compare: false },
  });
  await assert.rejects(
    bridge.processPlanJob(data()),
    (e) => e.code === "remote_pending",
  );
  rollout.mode = "thread"; // operator rolls back
  sim.release();
  await sim.settle();
  const r = await bridge.processPlanJob(data());
  assert.equal(r.mode, "hosted");
  assert.equal(executors.thread.calls, 0);
  assert.equal(store.reports()[0].mode, "hosted");
});

test("an unconfirmed submission stays hosted after rollback", async () => {
  const { bridge, sim, rollout, executors } = setup({
    hosted: { compare: false },
  });
  sim.loseNextAcks(1);
  await assert.rejects(bridge.processPlanJob(data()));
  rollout.mode = "thread";
  const r = await bridge.processPlanJob(data());
  assert.equal(r.mode, "hosted");
  assert.equal(executors.thread.calls, 0);
  assert.equal(sim.runCount(), 1);
});

test("work never offered to the hosted service follows the current rollout", async () => {
  const { bridge, rollout, executors, sim } = setup({ mode: "thread" });
  rollout.mode = "inline";
  const r = await bridge.processPlanJob(data());
  assert.equal(r.mode, "inline");
  assert.equal(executors.inline.calls, 1);
  assert.equal(sim.counters.createCalls, 0);
});

test("submission retries are bounded and never create a second run", async () => {
  const { bridge, sim, store } = setup();
  sim.loseNextAcks(100);
  for (let i = 0; i < 2; i++)
    await assert.rejects(
      bridge.processPlanJob(data()),
      (e) => e.code === "submit_unknown",
    );
  await assert.rejects(
    bridge.processPlanJob(data()),
    (e) => e.code === "submit_unconfirmed" && e.permanent,
  );
  assert.equal(sim.counters.createCalls, 3);
  assert.equal(sim.runCount(), 1);
  await assert.rejects(bridge.processPlanJob(data()), {
    code: "submit_unconfirmed",
  });
  assert.equal(store.operation(key).state, "blocked");
  assert.equal(store.operation(key).submitAttempts, 3);
});

test("stale completion is rejected when the plan changes during computation", async () => {
  const { bridge, sim, store } = setup({ autoRun: false });
  await assert.rejects(
    bridge.processPlanJob(data()),
    (e) => e.code === "remote_pending",
  );
  store.putSource("tenant-a", "plan-1", 2, syntheticPlan({ seed: 2 })); // user edits the plan
  sim.release();
  await sim.settle();
  assert.equal((await bridge.processPlanJob(data())).status, "superseded");
  assert.equal(store.reports().length, 0);
});

test("a job for an old source version is not computed", async () => {
  const { bridge, store, executors } = setup({ mode: "thread" });
  store.putSource("tenant-a", "plan-1", 2, syntheticPlan({ seed: 2 }));
  assert.equal((await bridge.processPlanJob(data(1))).status, "superseded");
  assert.equal(executors.thread.calls, 0);
  assert.equal((await bridge.processPlanJob(data(2))).status, "written");
});

test("concurrent redelivery defers to the active lease", async () => {
  const { bridge, store, executors } = setup({ mode: "thread" });
  const first = bridge.processPlanJob(data());
  await assert.rejects(bridge.processPlanJob(data()), {
    code: "operation_busy",
    permanent: false,
  });
  assert.equal((await first).written, true);
  assert.equal(store.reports().length, 1);
  assert.equal(executors.thread.calls, 1);
});

test("tenant boundaries: same plan ID in two tenants stays separate", async () => {
  const { bridge, store, sim } = setup();
  store.putSource("tenant-b", "plan-1", 1, syntheticPlan({ seed: 9 }));
  const b = { tenantId: "tenant-b", planId: "plan-1", actorId: "user-9" };
  await bridge.processPlanJob(data());
  await bridge.processPlanJob(data(1, b));
  const reports = store.reports();
  assert.equal(reports.length, 2);
  assert.notEqual(
    reports[0].output.operationKey,
    reports[1].output.operationKey,
  );
  assert.equal(sim.runCount(), 2);
  await assert.rejects(
    store.claim({ ...store.operation(key), tenantId: "tenant-b" }, 1000),
    { code: "scope_mismatch" },
  );
});

test("a hosted result for another operation is rejected and not written", async () => {
  const store = createMemoryStore();
  const foreign = allocate({
    v: 1,
    operationKey: operationKey("tenant-b", "plan-1", 1),
    ...syntheticPlan(),
  });
  const { bridge, sim } = setup({ store });
  const get = sim.client.runs.get;
  sim.client.runs.get = async (id) => ({
    ...(await get(id)),
    status: "succeeded",
    output: foreign,
  });
  await assert.rejects(
    bridge.processPlanJob(data()),
    (e) => e.code === "invalid_output" && e.permanent,
  );
  assert.equal(store.reports().length, 0);
  assert.equal(store.operation(key).state, "failed");
});

test("input drift under the same key is a permanent conflict, not a new run", async () => {
  const { bridge, sim, store } = setup({ autoRun: false });
  // Someone earlier submitted different input with this operation's key.
  await sim.client.runs.create(job.name, {
    input: { changed: true },
    idempotencyKey: key,
  });
  await assert.rejects(
    bridge.processPlanJob(data()),
    (e) => e.code === "idempotency_conflict" && e.permanent,
  );
  assert.equal(store.operation(key).state, "conflict");
  assert.equal(sim.runCount(), 1);
});

test("failed hosted runs close the operation without an automatic replay", async () => {
  const { bridge, sim, store } = setup();
  sim.failNextRuns(1);
  await assert.rejects(
    bridge.processPlanJob(data()),
    (e) => e.code === "remote_failed" && e.permanent,
  );
  assert.equal(store.operation(key).state, "failed");
  await assert.rejects(bridge.processPlanJob(data()), {
    code: "remote_failed",
  });
  assert.equal(sim.runCount(), 1);
});

test("permissions are rechecked when the job runs", async () => {
  let allowed = true;
  const { bridge, store, executors } = setup({
    mode: "thread",
    allowed: () => allowed,
  });
  const queue = {
    added: [],
    add: async (name, d, opts) => {
      queue.added.push({ name, d, opts });
      return { id: "42" };
    },
  };
  const res = await bridge.requestPlan(scope, queue, { attempts: 5 });
  assert.equal(res.jobId, "42");
  assert.equal(queue.added[0].opts.jobId, undefined);
  assert.deepEqual(queue.added[0].d, data());
  allowed = false; // access revoked before the worker picks the job up
  assert.equal(
    (await bridge.processPlanJob(queue.added[0].d)).status,
    "forbidden",
  );
  assert.equal(executors.thread.calls, 0);
  assert.equal(store.reports().length, 0);
  assert.equal(res.operationKey, key);
});

test("malformed queue payloads are permanent errors", async () => {
  const { bridge } = setup();
  for (const bad of [
    null,
    {},
    { ...data(), extra: 1 },
    { ...data(), sourceVersion: "1" },
    { ...data(), tenantId: "../x" },
  ]) {
    await assert.rejects(
      bridge.processPlanJob(bad),
      (e) => e.code === "invalid_job" && e.permanent,
    );
  }
});

test("a timed out thread is stopped, recorded and never retried automatically", async () => {
  const { bridge, store, executors } = setup({ mode: "thread" });
  store.putSource(
    "tenant-a",
    "plan-1",
    1,
    syntheticPlan({ skus: 100, passes: 80_000 }),
  );
  executors.thread = counted(threadExecutor({ timeoutMs: 1 }));
  for (let i = 0; i < 2; i++) {
    await assert.rejects(bridge.processPlanJob(data()), {
      code: "local_timeout",
      permanent: true,
    });
  }
  assert.equal(executors.thread.calls, 1);
  assert.equal(store.operation(key).state, "failed");
});

test("a same-length incorrect cost with the original checksum fails trusted comparison", async () => {
  const { bridge, store, sim } = setup();
  const get = sim.client.runs.get;
  sim.client.runs.get = async (id) => {
    const run = await get(id);
    if (run.output) {
      const bytes = JSON.stringify(run.output).length;
      run.output.totals.cost++;
      assert.equal(JSON.stringify(run.output).length, bytes);
    }
    return run;
  };
  await assert.rejects(bridge.processPlanJob(data()), {
    code: "comparison_mismatch",
    permanent: true,
  });
  assert.equal(store.reports().length, 0);
  assert.equal(store.operation(key).state, "failed");
});

test("changed project after a lost response is blocked before another submit", async () => {
  const { bridge, sim, store } = setup();
  sim.loseNextAcks(1);
  await assert.rejects(bridge.processPlanJob(data()), {
    code: "submit_unknown",
  });
  const me = await sim.client.me();
  sim.client.me = async () => ({ ...me, projectId: "different" });
  await assert.rejects(bridge.processPlanJob(data()), {
    code: "hosted_target_changed",
  });
  assert.equal(sim.counters.createCalls, 1);
  assert.equal(store.operation(key).state, "pending");
});

test("the expected version and reference check remain pinned across a redeploy", async () => {
  const version = "ver_" + "0".repeat(32);
  const { bridge, sim, store } = setup({
    hosted: { expectedVersionId: version },
  });
  sim.loseNextAcks(1);
  await assert.rejects(bridge.processPlanJob(data()), {
    code: "submit_unknown",
  });
  await sim.settle();
  const next = setup({
    sim,
    store,
    mode: "thread",
    hosted: { expectedVersionId: "ver_" + "1".repeat(32), compare: false },
  });
  assert.equal((await next.bridge.processPlanJob(data())).mode, "hosted");
  assert.equal(next.executors.thread.calls, 1);
  assert.equal(store.operation(key).remoteVersionId, version);
});

test("pre-existing run for another version cannot publish after a new deployment", async () => {
  const { bridge, sim, store } = setup({
    hosted: { expectedVersionId: "ver_" + "1".repeat(32) },
  });
  for (let i = 0; i < 2; i++)
    await assert.rejects(bridge.processPlanJob(data()), {
      code: "unexpected_job_version",
    });
  assert.equal(store.operation(key).state, "failed");
  assert.equal(store.operation(key).errorCode, "unexpected_job_version");
  assert.ok(store.operation(key).remoteRunId);
  assert.equal(sim.counters.createCalls, 1);
  assert.equal(store.reports().length, 0);
});

test("missing or expired results are never replayed or recomputed", async () => {
  for (const missing of [false, true]) {
    const { bridge, sim, store, executors } = setup();
    const get = sim.client.runs.get;
    sim.client.runs.get = async (id) => {
      if (missing) throw Object.assign(new Error(), { status: 404 });
      return { ...(await get(id)), status: "succeeded", output: null };
    };
    for (let i = 0; i < 2; i++) {
      await assert.rejects(bridge.processPlanJob(data()), {
        code: missing ? "remote_missing" : "result_unavailable",
      });
    }
    assert.equal(sim.counters.createCalls, 1);
    assert.equal(store.reports().length, 0);
    assert.equal(executors.thread.calls, 0);
  }
});

test("aborted requests are bounded even for a client that ignores cancellation", async () => {
  const { bridge, sim } = setup({ hosted: { requestTimeoutMs: 10 } });
  let signal;
  sim.client.runs.create = (_name, opts) => {
    signal = opts.signal;
    return new Promise(() => {});
  };
  await assert.rejects(bridge.processPlanJob(data()), {
    code: "submit_unknown",
  });
  assert.equal(signal.aborted, true);
});

test("only the expired lease's replacement can close a pending operation", async () => {
  let now = 1;
  const store = createMemoryStore({ now: () => now });
  const { bridge, executors } = setup({ store, mode: "thread", leaseMs: 1000 });
  executors.thread.compute = async (input) => {
    now += 1001;
    return allocate(input);
  };
  await assert.rejects(bridge.processPlanJob(data()), { code: "lease_lost" });
  assert.equal(store.reports().length, 0);
  assert.equal(store.operation(key).state, "pending");
});

test("a changed plan cannot reuse an already written version", async () => {
  const { bridge, store } = setup({ mode: "inline" });
  assert.equal((await bridge.processPlanJob(data())).written, true);
  store.putSource("tenant-a", "plan-1", 1, syntheticPlan({ seed: 4 }));
  await assert.rejects(bridge.processPlanJob(data()), {
    code: "source_changed_without_version",
  });
  assert.equal(store.operation(key).state, "written");
  assert.equal(store.reports().length, 1);
});

test("only a literal permission grant allows enqueue or processing", async () => {
  const { bridge, store } = setup({ allowed: () => ({ allowed: false }) });
  await assert.rejects(bridge.requestPlan(scope, {}), { code: "forbidden" });
  assert.deepEqual(await bridge.processPlanJob(data()), {
    status: "forbidden",
  });
  assert.equal(store.operation(key), null);
});

test("a checkpoint survives permission loss and a restart without another hosted call", async () => {
  let allowed = true;
  const { bridge, store, sim } = setup({ allowed: () => allowed });
  const finish = store.finish;
  store.finish = (...args) => {
    allowed = false;
    return finish(...args);
  };
  assert.deepEqual(await bridge.processPlanJob(data()), {
    status: "forbidden",
  });
  assert.ok(store.operation(key).stagedOutput);
  assert.equal(store.reports().length, 0);
  store.finish = finish;
  const next = createPlanBridge({
    store,
    authorize: async () => true,
    executors: {},
  });
  assert.equal((await next.processPlanJob(data())).mode, "hosted");
  assert.equal(sim.counters.createCalls, 1);
});

test("transport limits run before identity lookup or submission and allow local rollback", async () => {
  const { bridge, store, sim, rollout } = setup();
  const large = syntheticPlan({
    skus: 1200,
    weeks: 52,
    warehouses: 1,
    passes: 0,
  });
  for (const sku of large.skus) sku.demand.fill(99999);
  store.putSource("tenant-a", "plan-1", 1, large);
  sim.client.me = () => {
    throw new Error("unexpected");
  };
  await assert.rejects(bridge.processPlanJob(data()), {
    code: "input_too_large",
  });
  assert.equal(sim.counters.createCalls, 0);
  rollout.mode = "thread";
  assert.equal((await bridge.processPlanJob(data())).mode, "thread");
});
