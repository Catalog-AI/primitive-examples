import assert from "node:assert/strict";
import test from "node:test";
import { assembleForecast } from "./assemble-forecast.mjs";

// Recorded single-seed simulation outputs at stock 300 and 100,000 trials.
// Positions 0, 1 and 4 deliberately have the same input.
const expected = [
  [41, 49415, 1319085],
  [41, 49415, 1319085],
  [42, 49423, 1324626],
  [43, 49266, 1327278],
  [41, 49415, 1319085],
].map(([seed, stockouts, totalShortfall], index) => ({
  index,
  seed,
  stock: 300,
  trials: 100000,
  stockouts,
  totalShortfall,
}));
const inputs = expected.map(({ seed, stock, trials }) => ({
  seed,
  stock,
  trials,
}));
const plan = { version: "close-17-v1", inputs, chunkSize: 2 };
function chunk(start) {
  return {
    version: plan.version,
    start,
    rows: structuredClone(expected.slice(start, start + 2)),
  };
}

test("a repeated chunk can hide a missing range even with the right trial count", () => {
  const delivered = [chunk(4), chunk(0), chunk(0)];
  const raw = delivered.flatMap((c) => c.rows);
  assert.equal(raw.length, inputs.length);
  assert.equal(
    raw.reduce((n, r) => n + r.trials, 0),
    500000,
  );
  assert.deepEqual(assembleForecast(plan, delivered), {
    complete: false,
    missing: [2],
  });
  delivered.push(chunk(2));
  assert.deepEqual(assembleForecast(plan, delivered), {
    complete: true,
    rows: expected,
    totals: { trials: 500000, stockouts: 246934, totalShortfall: 6609159 },
  });
});

test("an exact retry is harmless, a plausible conflicting replay aborts assembly", () => {
  const replay = chunk(0);
  replay.rows[1].totalShortfall++;
  assert.throws(
    () => assembleForecast(plan, [chunk(0), chunk(2), chunk(4), replay]),
    /Conflicting/,
  );
  assert.throws(
    () => assembleForecast(plan, [replay, chunk(0)]),
    /Conflicting/,
  );
});

test("reject wrong snapshot, swapped identical inputs, missing positions and shifted ranges", () => {
  assert.throws(
    () => assembleForecast(plan, [{ ...chunk(0), version: "close-17-v2" }]),
    /version/,
  );
  const swapped = chunk(0);
  swapped.rows.reverse();
  assert.throws(() => assembleForecast(plan, [swapped]), /row/);
  const absent = chunk(2);
  delete absent.rows[1].index;
  assert.throws(() => assembleForecast(plan, [absent]), /row/);
  delete absent.rows[1];
  assert.throws(() => assembleForecast(plan, [absent]), /row/);
  for (const start of [undefined, -1, 1, 1.5, 5, "0"])
    assert.throws(
      () => assembleForecast(plan, [{ ...chunk(0), start }]),
      /range/,
    );
  assert.throws(
    () => assembleForecast(plan, [{ ...chunk(0), rows: [expected[0]] }]),
    /range/,
  );
  assert.throws(
    () => assembleForecast(plan, [{ ...chunk(0), start: 2 }]),
    /row/,
  );
});

test("check echoed fields and possible integer results", () => {
  for (const patch of [
    { seed: 42 },
    { stock: 301 },
    { trials: 1 },
    { stockouts: 100001 },
    { stockouts: -1 },
    { stockouts: 0 },
    { totalShortfall: 1 },
    { totalShortfall: 1.5 },
    { totalShortfall: 30000001 },
  ]) {
    const changed = chunk(0);
    Object.assign(changed.rows[0], patch);
    assert.throws(() => assembleForecast(plan, [changed]), /row|Impossible/);
  }
});

test("validate the entire plan even when no deliveries have arrived", () => {
  for (const invalid of [[], Array(121).fill(inputs[0]), Array(1)])
    assert.throws(() => assembleForecast({ ...plan, inputs: invalid }, []));
  for (const patch of [
    { seed: 0 },
    { seed: 2147483647 },
    { stock: -1 },
    { stock: 10001 },
    { trials: 0 },
    { trials: 100001 },
    { trials: 2.5 },
    { stock: "300" },
  ])
    assert.throws(
      () =>
        assembleForecast({ ...plan, inputs: [{ ...inputs[0], ...patch }] }, []),
      /input/,
    );
  const valid = [
    { seed: 1, stock: 0, trials: 1 },
    ...Array(119).fill({ seed: 2147483646, stock: 10000, trials: 100000 }),
  ];
  assert.deepEqual(
    assembleForecast({ ...plan, inputs: valid, chunkSize: 120 }, []),
    { complete: false, missing: [0] },
  );
  for (const chunkSize of [0, -1, 0.5, 121])
    assert.throws(() => assembleForecast({ ...plan, chunkSize }, []), /plan/);
});

test("a plausible wrong value with no competing receipt needs independent verification", () => {
  const changed = chunk(0);
  changed.rows[0].totalShortfall++;
  const result = assembleForecast(plan, [changed, chunk(2), chunk(4)]);
  assert.equal(result.complete, true);
  assert.equal(result.totals.totalShortfall, 6609160);
});
