import assert from "node:assert/strict";
import { test } from "node:test";
import { simulate, evaluate } from "./demand.mjs";

const histogram = (counts) => Array.from({ length: 601 }, (_, units) => counts[units] ?? 0);
const uneven = Object.freeze(histogram({ 10: 50_000, 20: 40_000, 30: 9000, 600: 1000 }));
const simulated = simulate();

test("stock equal to demand covers the period", () => {
  for (const [stock, covered, totalShortfall] of [
    [0, 0, 2_170_000],
    [9, 0, 1_270_000],
    [10, 50_000, 1_170_000],
    [19, 50_000, 720_000],
    [20, 90_000, 670_000],
    [599, 99_000, 1000],
    [600, 100_000, 0],
  ]) {
    assert.deepEqual(evaluate(uneven, stock, 90), {
      stock,
      target: 90,
      covered,
      stockouts: 100_000 - covered,
      totalShortfall,
      threshold: 20,
      priorCovered: 50_000,
      atThreshold: 90_000,
    });
  }
});

test("the threshold is the first stock level to reach the target", () => {
  for (const [target, threshold, priorCovered, atThreshold] of [
    [1, 10, 0, 50_000],
    [50, 10, 0, 50_000],
    [51, 20, 50_000, 90_000],
    [90, 20, 50_000, 90_000],
    [91, 30, 90_000, 99_000],
    [99, 30, 90_000, 99_000],
    [100, 600, 99_000, 100_000],
  ]) {
    const result = evaluate(uneven, 0, target);
    assert.deepEqual(
      [result.threshold, result.priorCovered, result.atThreshold],
      [threshold, priorCovered, atThreshold],
      `target ${target}%`,
    );
  }
});

test("one period short of the target is not enough", () => {
  const result = evaluate(histogram({ 0: 999, 5: 1, 10: 99_000 }), 0, 1);
  assert.equal(result.threshold, 5);
  assert.equal(result.priorCovered, 999);
  assert.equal(result.atThreshold, 1000);
});

test("handles all demand at either end", () => {
  const none = evaluate(histogram({ 0: 100_000 }), 0, 100);
  assert.deepEqual(none, {
    stock: 0, target: 100, covered: 100_000, stockouts: 0, totalShortfall: 0,
    threshold: 0, priorCovered: 0, atThreshold: 100_000,
  });
  const most = evaluate(histogram({ 600: 100_000 }), 599, 1);
  assert.deepEqual(most, {
    stock: 599, target: 1, covered: 0, stockouts: 100_000, totalShortfall: 100_000,
    threshold: 600, priorCovered: 0, atThreshold: 100_000,
  });
});

test("the simulation is repeatable, frozen and complete", () => {
  assert.ok(Array.isArray(simulated));
  assert.ok(Object.isFrozen(simulated));
  assert.equal(simulated.length, 601);
  assert.equal(simulated.reduce((sum, count) => sum + count, 0), 100_000);
  assert.deepEqual(simulate(), simulated);
});

test("the simulated demand matches known results", () => {
  const middle = evaluate(simulated, 300, 50);
  assert.equal(middle.covered, 50_585);
  assert.equal(middle.stockouts, 49_415);
  assert.equal(middle.totalShortfall, 1_319_085);
  assert.ok(middle.threshold <= 300);
  assert.ok(evaluate(simulated, 300, 51).threshold > 300);

  assert.equal(evaluate(simulated, 0, 50).totalShortfall, 29_997_163);
  const full = evaluate(simulated, 600, 50);
  assert.equal(full.stockouts, 0);
  assert.equal(full.totalShortfall, 0);
});

test("every simulated threshold agrees with coverage at and just below it", () => {
  for (let target = 1; target <= 100; target++) {
    const { threshold, priorCovered, atThreshold } = evaluate(simulated, 300, target);
    assert.ok(priorCovered < target * 1000, `target ${target}%`);
    assert.ok(atThreshold >= target * 1000, `target ${target}%`);
    assert.equal(evaluate(simulated, threshold, target).covered, atThreshold);
    assert.equal(evaluate(simulated, threshold - 1, target).covered, priorCovered);
  }
});

test("rejects invalid input", () => {
  for (const stock of [-1, 601, 1.5, NaN, "300", undefined]) {
    assert.throws(() => evaluate(uneven, stock, 90), RangeError, `stock ${stock}`);
  }
  for (const target of [0, 101, 1.5, NaN, "90", undefined]) {
    assert.throws(() => evaluate(uneven, 300, target), RangeError, `target ${target}`);
  }

  const sparse = new Array(601);
  sparse[10] = 100_000;
  for (const [name, counts] of Object.entries({
    missing: undefined,
    null: null,
    "too short": uneven.with(600, 0).with(10, 51_000).slice(0, 600),
    "too long": [...uneven, 0],
    "sum too low": histogram({ 10: 99_999 }),
    "sum too high": histogram({ 10: 100_001 }),
    negative: histogram({ 10: -1, 20: 100_001 }),
    fractional: histogram({ 10: 0.5, 20: 99_999.5 }),
    "not a number": histogram({ 10: NaN, 20: 100_000 }),
    sparse,
  })) {
    assert.throws(() => evaluate(counts, 300, 90), RangeError, name);
  }
});

test("one extra unit cuts the total shortfall by the previous stockout count", () => {
  let before = evaluate(simulated, 0, 95);
  for (let stock = 1; stock <= 600; stock++) {
    const after = evaluate(simulated, stock, 95);
    assert.equal(before.totalShortfall - after.totalShortfall, before.stockouts);
    assert.equal(after.covered - before.covered, simulated[stock]);
    before = after;
  }
});
