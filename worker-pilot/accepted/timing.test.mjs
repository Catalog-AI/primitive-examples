import assert from "node:assert/strict";
import { test } from "node:test";
import { timeline } from "./timing.mjs";
import { watchForecast } from "../../examples/hono-forecast/watch.mjs";

const run = (finishMs, reopenMs = 0, lostReply = false) => timeline({ finishMs, reopenMs, lostReply });
const getTimes = ({ events }) => events.filter((e) => e.method === "GET").map((e) => e.atMs);

test("a lost reply still leaves one saved approval to find with GET", () => {
  assert.deepEqual(run(3000, 5000, true), {
    events: [
      { method: "POST", atMs: 0, code: 202, received: false },
      { method: "GET", atMs: 5000, code: 200, received: true },
    ],
    clientOutcome: "succeeded",
    savedJobs: 1,
    serverFinishedAtMs: 3000,
    lastCheckMs: 5000,
    resultSeenAtMs: 5000,
  });
});

test("losing the reply changes only whether the POST reply was received", () => {
  for (const [finishMs, reopenMs] of [[3000, 5000], [2500, 0], [120_000, 0]]) {
    const normal = run(finishMs, reopenMs);
    const lost = run(finishMs, reopenMs, true);
    assert.equal(normal.events[0].received, true);
    assert.equal(lost.events[0].received, false);
    lost.events[0].received = true;
    assert.deepEqual(lost, normal);
  }
});

test("a result is visible at its finish time, or at the next poll if 1 ms late", () => {
  const polls = [0, 1000, 3000, 7000, 15_000];
  const reopenMs = 500;
  polls.forEach((offset, i) => {
    const atMs = reopenMs + offset;
    const onTime = run(atMs, reopenMs);
    assert.equal(onTime.resultSeenAtMs, atMs);
    assert.deepEqual(getTimes(onTime), polls.slice(0, i + 1).map((ms) => reopenMs + ms));

    const late = run(atMs + 1, reopenMs);
    const next = polls[i + 1];
    assert.equal(late.serverFinishedAtMs, atMs + 1);
    assert.equal(late.resultSeenAtMs, next === undefined ? null : reopenMs + next);
  });
});

test("finishing 1 ms after the last poll leaves the client pending", () => {
  const result = run(15_001);
  assert.deepEqual(getTimes(result), [0, 1000, 3000, 7000, 15_000]);
  assert.deepEqual(result.events.map((e) => e.code), [202, 202, 202, 202, 202, 202]);
  assert.equal(result.clientOutcome, "pending");
  assert.equal(result.savedJobs, 1);
  assert.equal(result.lastCheckMs, 15_000);
  assert.equal(result.resultSeenAtMs, null);
});

test("accepts the input limits", () => {
  assert.equal(run(1, 0).resultSeenAtMs, 1000);
  assert.deepEqual(getTimes(run(1, 120_000)), [120_000]);
  assert.equal(run(120_000, 120_000).resultSeenAtMs, 120_000);
  assert.equal(run(120_000, 119_999).resultSeenAtMs, 120_999);
});

test("rejects invalid input", () => {
  for (const finishMs of [0, 120_001, 1.5, NaN, "1", undefined]) {
    assert.throws(() => timeline({ finishMs, reopenMs: 0, lostReply: false }), RangeError);
  }
  for (const reopenMs of [-1, 120_001, 0.5, NaN, "0", undefined]) {
    assert.throws(() => timeline({ finishMs: 1, reopenMs, lostReply: false }), RangeError);
  }
  for (const lostReply of [0, "false", undefined]) {
    assert.throws(() => timeline({ finishMs: 1, reopenMs: 0, lostReply }), TypeError);
  }
});

test("the Hono client makes the same checks as the page", async t => {
  let now = 0;
  // Make the client's pauses advance a test clock. Individual reads return immediately.
  t.mock.method(globalThis, "setTimeout", (fn, ms) => setImmediate(() => {
    now += ms;
    fn();
  }));
  t.mock.method(globalThis, "clearTimeout", clearImmediate);

  for (const reopenMs of [0, 1000, 2000, 12000]) {
    for (const finishMs of [1, 1000, 2000, 3000, 4000, 7000, 7001, 15000, 15001, 23000, 45000]) {
      now = reopenMs;
      const reads = [];
      const outcome = await watchForecast(async () => {
        const done = now >= finishMs;
        const status = done ? 200 : 202;
        reads.push({ method: "GET", atMs: now, code: status, received: true });
        return Response.json(done
          ? { status: "succeeded", result: { stockoutPercent: 6.23 } }
          : { status: "pending" }, { status });
      });
      const model = run(finishMs, reopenMs, true);
      assert.deepEqual(model.events.slice(1), reads);
      assert.equal(model.clientOutcome, outcome.status);
    }
  }
});
