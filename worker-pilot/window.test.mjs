import assert from "node:assert/strict";
import test from "node:test";
import { analyzeJsonText, findOverloadWindow } from "./window.mjs";

const job = (readyMs, dueMs, workMs = 4) => ({ readyMs, dueMs, workMs });

test("two late inputs collide even when overall capacity is ample", () => {
  const rows = [job(4, 10), job(6, 11), job(0, 20)];
  const report = findOverloadWindow(rows);
  assert.equal(report.verdict, "overloaded");
  assert.equal(report.minSlotsLowerBound, 2);
  assert.deepEqual(report.worst, {
    startMs: 4,
    endMs: 11,
    lengthMs: 7,
    requiredMs: 8,
    excessMs: 1,
    rowsInside: 2,
  });
  assert.deepEqual(findOverloadWindow(rows.reverse()), report);
  assert.equal(
    findOverloadWindow([job(0, 10), job(0, 11), job(0, 20)]).verdict,
    "inconclusive",
  );
});

test("capacity alone misses an uninterrupted job split by a fixed window", () => {
  const r = findOverloadWindow([job(0, 6, 4), job(2, 4, 2)]);
  assert.equal(r.verdict, "inconclusive");
  assert.equal(r.worst.excessMs, 0);
  assert.equal(findOverloadWindow([job(0, 3)]).rowsLongerThanOwnWindow, 1);
  assert.equal(findOverloadWindow([job(0, 7), job(0, 7)]).worst.excessMs, 1);
});

test("JSON cannot silently change a duration", () => {
  const row = '{"readyMs":0,"dueMs":1,"workMs":1}';
  assert.equal(analyzeJsonText("[\n " + row + "\n]").verdict, "inconclusive");
  for (const input of [
    "[]",
    "[{}]",
    '[{"readyMs":0,"dueMs":1,"workMs":2,"workMs":1}]',
    '[{"readyMs":0,"dueMs":1,"workMs":1.00000000000000001}]',
    JSON.stringify([job(2, 2)]),
    JSON.stringify([job(0, 1, 0)]),
  ])
    assert.throws(() => analyzeJsonText(input), RangeError);
});
