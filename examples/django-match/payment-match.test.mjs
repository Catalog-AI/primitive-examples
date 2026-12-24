import assert from "node:assert/strict";
import test from "node:test";
import job from "./jobs/payment-match.ts";

test("use each invoice at most once and prefer the fewest invoices", async () => {
  for (const [invoices, payment, minimumInvoices] of [
    [[50, 75], 125, 2],
    [[50], 100, null],
    [[50, 50], 100, 2],
    [[50, 75, 125], 125, 1],
    [Array(100).fill(2500), 250000, 100],
  ]) {
    const batch = job.input.parse({ invoices, payment });
    assert.deepEqual(await job.run(batch), { minimumInvoices });
  }
});

test("validate whole cents and bounds before allocating the table", async () => {
  const valid = { invoices: [1], payment: 1 };
  for (const invalid of [0, -1, 1.1, "1", true, 250001]) {
    assert.throws(() => job.input.parse({ ...valid, payment: invalid }));
    assert.throws(() => job.input.parse({ ...valid, invoices: [invalid] }));
  }
  for (const invoices of [[], Array(101).fill(1), Array(1)]) {
    assert.throws(() => job.input.parse({ invoices, payment: 1 }));
  }
  assert.throws(() => job.input.parse({ ...valid, owner: 1 }));
  await assert.rejects(job.run(valid, { signal: AbortSignal.abort() }), { name: "AbortError" });
});
