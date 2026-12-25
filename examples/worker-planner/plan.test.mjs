import assert from "node:assert/strict";
import { test } from "node:test";

import { describe, plan } from "./plan.mjs";

const DAY = 86_400_000;
const SUMMARY = ["source", "deadlineMs", "maxWorkers", "count", "lateEvenWithoutWaiting", "firstOnTimeSlots", "comparisons"];
const COLUMNS = ["slots", "late", "p95WaitMs", "p95TotalMs", "maxWaitMs", "maxTotalMs", "lastFinishMs"];
const DEMO = [[0, 45000], [0, 30000], [0, 18000], [5000, 12000], [10000, 10000], [10000, 15000]];
const HAND = [[0, 4000], [0, 4000], [1000, 2000], [9000, 1000]];

const example = (deadlineMs, maxWorkers) => ({ source: "example", deadlineMs, maxWorkers });
const timings = (pairs, deadlineMs, maxWorkers) => ({
  source: "timings", deadlineMs, maxWorkers,
  jobs: pairs.map(([arrivalMs, runMs]) => ({ arrivalMs, runMs })),
});
const burst = (count, runMs = 1000, arrivalMs = 0) => Array.from({ length: count }, () => [arrivalMs, runMs]);
const summary = (result) => [result.count, result.lateEvenWithoutWaiting, result.firstOnTimeSlots];
const table = (result) => result.comparisons.map((item) => COLUMNS.map((key) => item[key]));

// Runs plan() and checks the output contract that every valid input must meet.
function run(input) {
  const result = plan(input);
  assert.deepEqual(Reflect.ownKeys(result).sort(), [...SUMMARY].sort());
  for (const key of ["source", "deadlineMs", "maxWorkers"]) assert.equal(result[key], input[key]);
  assert.deepEqual(result.comparisons.map(({ slots }) => slots), Array.from({ length: input.maxWorkers }, (_, i) => i + 1));
  for (const item of result.comparisons) {
    assert.deepEqual(Reflect.ownKeys(item).sort(), [...COLUMNS].sort());
    for (const key of COLUMNS) assert.ok(Number.isSafeInteger(item[key]) && item[key] >= 0, key);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
  return result;
}

test("six sample jobs give known numbers from either source", () => {
  const result = run(example(45000, 3));
  assert.deepEqual(summary(result), [6, 0, 3]);
  assert.deepEqual(table(result), [
    [1, 5, 105000, 120000, 105000, 120000, 130000],
    [2, 4, 47000, 62000, 47000, 62000, 72000],
    [3, 0, 20000, 45000, 20000, 45000, 45000],
  ]);
  assert.deepEqual({ ...run(timings(DEMO, 45000, 3)), source: "example" }, result);
});

// README example. Finish times in seconds, in job order:
// 1 worker: 4, 8, 10, 11. 2 workers: 4, 4, 6, 10. 3 workers: 4, 4, 3, 10.
test("hand-checkable queue with delayed arrivals", () => {
  const result = run(timings(HAND, 4000, 3));
  assert.deepEqual(summary(result), [4, 0, 3]);
  assert.deepEqual(table(result), [
    [1, 2, 7000, 9000, 7000, 9000, 11000],
    [2, 1, 3000, 5000, 3000, 5000, 10000],
    [3, 0, 0, 4000, 0, 4000, 10000],
  ]);
  // Two workers take at most 5 s, and finishing exactly on the deadline is on time.
  assert.equal(run(timings(HAND, 5000, 3)).firstOnTimeSlots, 2);
  assert.equal(run(timings(HAND, 4999, 3)).firstOnTimeSlots, 3);
});

test("no on-time count: a run is too long, or the tested cap is too low", () => {
  const tooLong = run(example(44999, 64));
  assert.deepEqual(summary(tooLong), [6, 1, null]);
  assert.equal(tooLong.comparisons.at(-1).late, 1);
  assert.deepEqual(summary(run(example(45000, 2))), [6, 0, null]);
});

test("uneven arrivals leave idle gaps and ties keep input order", () => {
  const jobs = [[0, 1000], [0, 5000], [20000, 3000], [20000, 1000]];
  assert.deepEqual(table(run(timings(jobs, 5000, 2))), [
    [1, 1, 3000, 6000, 3000, 6000, 24000],
    [2, 0, 0, 5000, 0, 5000, 23000],
  ]);
});

test("p95 uses nearest rank", () => {
  // One worker and equal 1 s runs: job k waits k - 1 seconds and totals k seconds.
  for (const [count, rank] of [[20, 19], [21, 20], [128, 122]]) {
    const [row] = table(run(timings(burst(count), 1000, 1)));
    assert.deepEqual(row, [1, count - 1, (rank - 1) * 1000, rank * 1000, (count - 1) * 1000, count * 1000, count * 1000]);
  }
});

test("upper limits stay exact", () => {
  const spread = run(timings(burst(128), 2000, 64));
  assert.equal(spread.firstOnTimeSlots, 64);
  assert.equal(spread.comparisons[62].late, 2);

  const longest = run(timings(burst(128, DAY, DAY), DAY, 64));
  assert.equal(longest.lateEvenWithoutWaiting, 0);
  assert.deepEqual(table(longest)[0], [1, 127, 121 * DAY, 122 * DAY, 127 * DAY, 128 * DAY, 129 * DAY]);
  assert.deepEqual(table(longest)[63], [64, 64, DAY, 2 * DAY, DAY, 2 * DAY, 3 * DAY]);
});

test("rejects invalid input without echoing values", () => {
  const valid = timings([[0, 1]], 1, 1);
  assert.equal(run(valid).firstOnTimeSlots, 1);
  const { jobs, ...noJobs } = valid;
  const bad = [undefined, null, [], "private-value", {}, noJobs, { ...example(1, 1), jobs }, { ...valid, extra: 1 }];
  for (const source of [undefined, "Example", "private-value"]) bad.push({ ...valid, source });
  for (const value of [undefined, null, 0, -1, 1.5, NaN, Infinity, "private-value", "1"]) {
    bad.push({ ...valid, deadlineMs: value }, { ...valid, maxWorkers: value }, { ...valid, jobs: [{ arrivalMs: 0, runMs: value }] });
  }
  bad.push({ ...valid, deadlineMs: DAY + 1 }, { ...valid, maxWorkers: 65 });
  for (const value of [null, {}, [], [null], [[0, 1]], [{ arrivalMs: 0 }], [{ arrivalMs: 0, runMs: 1, extra: 1 }]]) {
    bad.push({ ...valid, jobs: value });
  }
  for (const pairs of [burst(129), [[-1, 1]], [[0.5, 1]], [["0", 1]], [[DAY + 1, 1]], [[0, DAY + 1]], [[2, 1], [1, 1]]]) {
    bad.push(timings(pairs, 1, 1));
  }
  const safeError = (error) => error instanceof Error && !error.message.includes("private-value");
  bad.forEach((input, i) => assert.throws(() => plan(input), safeError, `invalid case ${i}`));
});

test("accepts frozen input and returns fresh values", () => {
  const input = timings(HAND, 4000, 3);
  input.jobs.forEach(Object.freeze);
  Object.freeze(input.jobs);
  for (const frozen of [Object.freeze(input), Object.freeze(example(45000, 3))]) {
    const first = run(frozen);
    const expected = structuredClone(first);
    first.comparisons[0].late = -1;
    first.comparisons.pop();
    assert.deepEqual(run(frozen), expected);
  }
});

test("describe returns safe text with and without an on-time count", () => {
  for (const input of [example(45000, 3), example(45000, 2), example(44999, 3)]) {
    const text = describe(plan(input));
    assert.match(text, /\S/);
    assert.doesNotMatch(text, /[<>]|undefined|NaN|\[object/);
  }
});
