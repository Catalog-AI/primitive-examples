// Run with Node 24.20.0. Everything here is local and synthetic.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { createPlanBridge } from "./src/bridge.mjs";
import { sha256 } from "./jobs/allocation.mjs";
import { inlineExecutor, threadExecutor } from "./src/executors.mjs";
import { createMemoryStore } from "./src/stores/memory.mjs";
import { createHostedSimulator } from "./sim/hosted-simulator.mjs";
import { syntheticPlan, FULL_SCALE } from "./sim/synthetic.mjs";
import { DEMO_JOB, demoInput } from "./sim/demo-plan.mjs";
import job from "./jobs/plan-allocation.ts";

const data = DEMO_JOB;
const bytes = (value) => Buffer.byteLength(JSON.stringify(value));

async function measure(executor, input) {
  const start = performance.now();
  let last = start;
  let gap = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    gap = Math.max(gap, now - last);
    last = now;
  }, 100);
  try {
    const report = await executor.compute(input);
    const elapsed = performance.now() - start;
    await sleep(120); // let a delayed timer fire
    console.log(
      `  ${executor.mode.padEnd(7)}  ${elapsed.toFixed(0)} ms elapsed, longest timer gap ${gap.toFixed(0)} ms`,
    );
    return report;
  } finally {
    clearInterval(timer);
  }
}

console.log("1. Local CPU work with a 100 ms timer (a proxy for lock renewal)");
const sample = demoInput();
const inputHash = sha256(JSON.stringify(sample));
const baseline = await measure(inlineExecutor, sample);
assert.deepEqual(await measure(threadExecutor(), sample), baseline);
console.log(
  `  Identical reports, ${bytes(sample)} input bytes and ${bytes(baseline)} output bytes.`,
);
console.log("  Input SHA-256", inputHash);
console.log("  Report SHA-256", sha256(JSON.stringify(baseline)));

console.log("\n2. Simulated hosted recovery with in-memory state");
const store = createMemoryStore();
store.putSource(data.tenantId, data.planId, 1, syntheticPlan());
const sim = createHostedSimulator({
  jobs: { [job.name]: job },
  autoRun: false,
});
let mode = "hosted";
const deliver = () =>
  createPlanBridge({
    store,
    authorize: async () => true,
    rollout: () => mode,
    hosted: { client: sim.client },
  }).processPlanJob(data);

sim.loseNextAcks(1);
await assert.rejects(deliver(), { code: "submit_unknown" });
console.log(
  "  The simulator accepted the request and dropped the acknowledgement.",
);
await assert.rejects(deliver(), { code: "remote_pending" });
mode = "thread";
console.log(
  "  A replacement worker recovered the receipt. New work now uses threads.",
);
sim.release();
await sim.settle();
const result = await deliver();
assert.equal(result.mode, "hosted");
assert.equal(result.written, true);
assert.equal((await deliver()).duplicate, true);
assert.equal(sim.runCount(), 1);
assert.equal(store.reports().length, 1);
console.log(
  "  The pending run matched its local reference. Two submissions, one simulated run, one report.",
);

if (process.argv.includes("--full")) {
  console.log("\n3. Optional one-thread stress case", FULL_SCALE);
  const full = {
    v: 1,
    operationKey: sample.operationKey,
    ...syntheticPlan(FULL_SCALE),
  };
  const out = await measure(threadExecutor({ timeoutMs: 15 * 60_000 }), full);
  console.log(
    `  ${bytes(full)} input bytes, ${bytes(out)} output bytes, checksum ${out.checksum.slice(0, 16)}…`,
  );
}
