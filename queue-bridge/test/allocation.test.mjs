import { test } from "node:test";
import assert from "node:assert/strict";
import {
  allocate,
  parsePlanInput,
  parseAllocationOutput,
  LIMITS,
} from "../src/allocation.mjs";
import { inlineExecutor, threadExecutor } from "../src/executors.mjs";
import { operationKey } from "../src/bridge.mjs";
import { syntheticPlan } from "../sim/synthetic.mjs";
import job from "../jobs/plan-allocation.ts";
import manifest from "../jobs/plan-allocation.json" with { type: "json" };

const key = operationKey("tenant-a", "plan-1", 1);
const input = () => ({ v: 1, operationKey: key, ...syntheticPlan() });

test("hand-calculated two-week reference matches each execution path", async () => {
  const plan = {
    v: 1,
    operationKey: key,
    weeks: 2,
    passes: 0,
    warehouses: [{ id: "W", capacity: 5 }],
    skus: [
      { id: "A", priority: 2, demand: [3, 7] },
      { id: "B", priority: 1, demand: [4, 1] },
    ],
  };
  // Week 1 allocates [3,2], week 2 [5,0]. Unit costs are 54 and 63.
  for (const output of [
    allocate(plan),
    await threadExecutor().compute(plan),
    await job.run(job.input.parse(plan), {
      signal: new AbortController().signal,
      async progress() {},
    }),
  ]) {
    assert.deepEqual(output.skus, [
      ["A", 8, 2],
      ["B", 2, 3],
    ]);
    assert.deepEqual(output.totals, {
      demand: 15,
      allocated: 10,
      unmet: 5,
      cost: 558,
    });
    assert.equal(
      output.checksum,
      "d2166858eba93638ad9918babc877b9d3703292adaacadc23065f5870a672cf4",
    );
  }
});

test("allocation is deterministic and respects capacity and demand", () => {
  const a = allocate(input());
  const b = allocate(input());
  assert.deepEqual(a, b);
  assert.equal(
    parseAllocationOutput(a, { operationKey: key, input: input() }).checksum,
    a.checksum,
  );
  assert.ok(a.totals.unmet > 0, "synthetic capacity is constrained");
  const cap =
    input().warehouses.reduce((s, w) => s + w.capacity, 0) * input().weeks;
  assert.ok(a.totals.allocated <= cap);
});

test("refinement lowers or keeps cost without changing per-SKU totals", () => {
  const none = allocate({ ...input(), passes: 0 });
  const some = allocate({ ...input(), passes: 5 });
  assert.ok(some.totals.cost <= none.totals.cost);
  assert.deepEqual(some.skus, none.skus);
});

test("inline, thread and hosted job entry produce identical output", async () => {
  const inline = await inlineExecutor.compute(input());
  const thread = await threadExecutor().compute(input());
  const ctx = {
    signal: new AbortController().signal,
    async progress() {},
    log() {},
  };
  const hosted = await job.run(job.input.parse(input()), ctx);
  assert.deepEqual(thread, inline);
  assert.deepEqual(hosted, inline);
});

test("job entry matches its manifest", () => {
  assert.equal(job.name, manifest.name);
  assert.equal(job.timeoutSeconds, manifest.timeoutSeconds);
  assert.equal(job.maxAttempts, manifest.maxAttempts);
  assert.equal(manifest.inputSchema.properties.skus.maxItems, LIMITS.maxSkus);
  assert.equal(
    manifest.inputSchema.properties.passes.maximum,
    LIMITS.maxPasses,
  );
  assert.equal(manifest.inputSchema.properties.weeks.maximum, LIMITS.maxWeeks);
});

test("input validation rejects malformed, extra and oversized input as permanent", () => {
  const bad = [
    { ...input(), extra: 1 },
    { ...input(), v: 2 },
    { ...input(), operationKey: "x" },
    { ...input(), weeks: 0 },
    { ...input(), passes: 1.5 },
    { ...input(), skus: [] },
    { ...input(), skus: [{ id: "A", priority: 1, demand: [1, 2] }] },
    { ...input(), skus: [{ id: "A", priority: 1, demand: [1, 2, 3, -1] }] },
    { ...input(), skus: [...input().skus, input().skus[0]] },
    { ...input(), warehouses: [{ id: "bad id", capacity: 1 }] },
    null,
    [],
  ];
  for (const value of bad) {
    assert.throws(
      () => parsePlanInput(value),
      (e) => e.permanent === true && e.code === "invalid_input",
    );
  }
  const big = {
    ...input(),
    weeks: 52,
    skus: syntheticPlan({ skus: 1200, weeks: 52 }).skus.map((s) => ({
      ...s,
      demand: s.demand.map(() => 99999),
    })),
  };
  assert.ok(parsePlanInput(big), "the local parser has no transport limit");
  assert.throws(
    () => job.input.parse(big),
    (e) => e.code === "input_too_large",
  );
});

test("output validation rejects results for other operations or altered data", () => {
  const good = allocate(input());
  const other = operationKey("tenant-b", "plan-1", 1);
  const cases = [
    { ...good, operationKey: other },
    { ...good, inputDigest: "0".repeat(64) },
    { ...good, checksum: "nope" },
    { ...good, totals: { ...good.totals, cost: 0 } },
    { ...good, skus: new Array(good.skus.length) },
    { ...good, skus: good.skus.slice(1) },
    {
      ...good,
      skus: good.skus.map((r, i) => (i ? r : [r[0], r[1] + 1, r[2]])),
    },
    {
      ...good,
      totals: { ...good.totals, allocated: good.totals.allocated + 1 },
    },
    { ...good, extra: true },
  ];
  for (const value of cases) {
    assert.throws(
      () => parseAllocationOutput(value, { operationKey: key, input: input() }),
      (e) => e.code === "invalid_output",
    );
  }
});

test("a full rotation without an improving swap preserves every result", () => {
  for (const skus of [1, 2, 7, 20]) {
    for (const passes of [0, skus - 1, skus, skus * 3, 401]) {
      const plan = {
        v: 1,
        operationKey: key,
        ...syntheticPlan({ seed: skus, skus, weeks: 4, warehouses: 6, passes }),
      };
      plan.warehouses[0].capacity = 0;
      assert.deepEqual(
        allocate(plan),
        allocate(plan, { stopWhenStable: false }),
      );
    }
  }
});
