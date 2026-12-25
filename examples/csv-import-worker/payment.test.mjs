import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { matchPayment } from "./payment.mjs";

test("a matching invoice can hide a second combination", () => {
  const csv = readFileSync(new URL("./invoices.csv", import.meta.url), "utf8");
  assert.deepEqual(matchPayment({ csv, cents: 1250 }), { match: "ambiguous" });
  assert.deepEqual(matchPayment({ csv, cents: 2150 }), { match: "unique", invoices: ["INV-101", "INV-102"] });
  assert.deepEqual(matchPayment({ csv, cents: 1800 }), { match: "none" });
});

test("skip zero balances and never reuse a row to reconstruct a match", () => {
  const csv = "invoice_id,amount_cents\nA,7\nB,4\nC,3\nD,0\n";
  assert.deepEqual(matchPayment({ csv, cents: 10 }), { match: "unique", invoices: ["A", "C"] });
  assert.deepEqual(matchPayment({ csv, cents: 6 }), { match: "none" });
  assert.throws(() => matchPayment({ csv: csv + "A,1\n", cents: 1 }));
});
