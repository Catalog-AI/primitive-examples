// Run: node --test worker-pilot/fastapi/restart.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { replayInvoice, replayStop } from "./restart.mjs";

// point, pickUp, callback [starts, commits], durable [starts, commits, pickedUp]
const cases = [
  ["accepted", false, [0, 0], [0, 0, false]],
  ["accepted", true, [0, 0], [1, 1, true]],
  ["running", false, [1, 0], [1, 0, false]],
  ["running", true, [1, 0], [2, 1, true]], // interrupted work repeats
  ["saved", false, [1, 1], [1, 1, false]],
  ["saved", true, [1, 1], [1, 1, false]], // no extra calculation
];

for (const [point, pickUp, callback, durable] of cases) {
  test(`${point}, pickUp ${pickUp}`, () => {
    const result = point === "saved";
    const expected = {
      point,
      callback: {
        known: { request: false, receipt: false, result },
        pickedUp: false,
        starts: callback[0],
        commits: callback[1],
      },
      durable: {
        known: { request: true, receipt: true, result },
        pickedUp: durable[2],
        starts: durable[0],
        commits: durable[1],
      },
    };
    const actual = replayStop(point, pickUp);
    assert.deepEqual(actual, expected);
    assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);
  });
}

test("pickup is off by default", () => {
  for (const point of ["accepted", "running", "saved"]) {
    assert.deepEqual(replayStop(point), replayStop(point, false));
  }
});

test("replays and the two apps share no state", () => {
  const first = replayStop("running", true);
  first.callback.known.request = true;
  first.durable.known.result = true;
  const next = replayStop("running", true);
  assert.equal(next.callback.known.request, false);
  assert.equal(next.durable.known.result, false);
});

test("rejects invalid inputs", () => {
  for (const point of [undefined, null, "", "Saved", "queued", 1, ["saved"]]) {
    assert.throws(() => replayStop(point), TypeError);
  }
  for (const pickUp of [null, 0, 1, "true", {}]) {
    assert.throws(() => replayStop("accepted", pickUp), TypeError);
  }
});

// Pinned gh fastapi-worker v1.4.0 recover output, including the other owner's receipt.
test("lost 202: recover only owner 1's march even though owner 2 queued first", () => {
  const expected = {
    id: "march", lostStatus: 202, owner: 1, before: "pending", after: "succeeded",
    minimumInvoices: 2, otherOwner: 2, otherBefore: "pending", otherAfter: "pending",
  };
  assert.deepEqual(replayInvoice("recover"), expected);
  assert.deepEqual(replayInvoice(), { ...expected, after: "pending", minimumInvoices: null });
  assert.deepEqual(replayInvoice("next"), {
    ...expected, after: "pending", minimumInvoices: null, otherAfter: "succeeded",
  });
  assert.deepEqual(replayInvoice("recover"), expected);
  assert.throws(() => replayInvoice("march"), TypeError);
});
