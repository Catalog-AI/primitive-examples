// Exercise the real processor with a queue stand-in and hosted simulator.
// This clock advances only for fixed backoff. Queueing, request latency,
// computation and stalls would change when a real worker could observe a result.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createPlanBridge, operationKey } from "../src/bridge.mjs";
import { createPlanProcessor } from "../src/bullmq-worker.mjs";
import { allocate } from "../src/allocation.mjs";
import { createMemoryStore } from "../src/stores/memory.mjs";
import { createHostedSimulator } from "../sim/hosted-simulator.mjs";
import { syntheticPlan } from "../sim/synthetic.mjs";
import job from "../jobs/plan-allocation.ts";

class Unrecoverable extends Error {} // stands in for bullmq's UnrecoverableError
const scope = { tenantId: "tenant-a", planId: "plan-1", actorId: "user-1" };
const key = operationKey("tenant-a", "plan-1", 1);
const noLocal = { compute: () => assert.fail("local recalculation") };
function world() {
  const clock = { now: 0 };
  const store = createMemoryStore({ now: () => clock.now });
  const sim = createHostedSimulator({
    jobs: { [job.name]: job },
    autoRun: false,
  });
  const get = sim.client.runs.get;
  let polls = 0;
  sim.client.runs.get = (...args) => {
    polls++;
    return get(...args);
  };
  store.putSource("tenant-a", "plan-1", 1, syntheticPlan());
  // A new bridge over the same store and simulator models a new process.
  const restart = (rollout = "hosted") => {
    const bridge = createPlanBridge({
      store,
      authorize: async () => true,
      rollout: () => rollout,
      executors: { inline: noLocal, thread: noLocal },
      hosted: { client: sim.client, compare: false },
    });
    const handle = createPlanProcessor({
      UnrecoverableError: Unrecoverable,
      bridge,
    });
    return { bridge, handle };
  };
  return { clock, store, sim, restart, polls: () => polls };
}

async function enqueue(w) {
  let entry;
  const queue = {
    async add(name, data, opts) {
      entry = { name, data, opts };
      return { id: "job-1" };
    },
  };
  assert.equal(
    (await w.restart().bridge.requestPlan(scope, queue)).jobId,
    "job-1",
  );
  const { attempts, backoff, removeOnFail } = entry.opts;
  assert.equal(attempts, 240);
  assert.deepEqual(backoff, { type: "fixed", delay: 10_000 });
  assert.equal(removeOnFail, false);
  return entry;
}

// The initial delivery happens immediately. Only retries wait for backoff.
async function deliver(w, entry, remoteDoneAt) {
  const { attempts, backoff } = entry.opts;
  const worker = w.restart();
  for (let n = 1; n <= attempts; n++) {
    w.clock.now = (n - 1) * backoff.delay;
    if (w.clock.now >= remoteDoneAt) {
      w.sim.release();
      await w.sim.settle();
    }
    try {
      return await worker.handle(entry);
    } catch (error) {
      assert.ok(error instanceof Error && !(error instanceof Unrecoverable));
      assert.equal(error.message, "remote_pending");
    }
  }
  return null;
}

test("240 deliveries give one immediate poll and 239 fixed waits", async () => {
  const hit = world();
  const result = await deliver(hit, await enqueue(hit), 2_390_000);
  assert.equal(result.written, true);
  assert.equal(hit.polls(), 240);
  assert.equal(hit.store.reports().length, 1);
});

test("a result ready 1 ms after the last poll needs a new delivery", async () => {
  const w = world();
  const entry = await enqueue(w);
  const readyAt = 2_390_001;
  assert.equal(await deliver(w, entry, readyAt), null);
  assert.equal(w.clock.now, readyAt - 1);
  assert.equal(w.polls(), 240);
  w.clock.now = readyAt;
  w.sim.release();
  await w.sim.settle();
  const op = w.store.operation(key);
  assert.equal(op.state, "pending");
  assert.equal(
    (await w.sim.client.runs.get(op.remoteRunId)).status,
    "succeeded",
  );
  assert.deepEqual(w.store.reports(), []); // the owner sees an unfinished report

  // After a deploy that also rolled back to threads: a recreated worker and one
  // fresh delivery stand in for job.retry("failed", { resetAttemptsMade: true }).
  w.clock.now = 3_600_000;
  const after = w.restart("thread");
  assert.deepEqual(await after.handle(entry), {
    status: "written",
    operationKey: key,
    mode: "hosted",
    written: true,
  });
  assert.equal(w.store.reports().length, 1);
  assert.deepEqual(
    w.store.reports()[0].output,
    allocate(JSON.parse(op.inputJson)),
  );
  assert.equal((await after.handle(entry)).duplicate, true);
  assert.equal(w.sim.counters.createCalls, 1);
  assert.equal(w.sim.counters.runsStarted, 1);
  assert.equal(w.store.reports().length, 1);
});
