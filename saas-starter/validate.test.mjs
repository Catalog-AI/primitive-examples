import assert from "node:assert/strict";
import test from "node:test";
import { validateInventory } from "./app/api/forecasts/validate.ts";

const summary = "stock,trials,stockouts,total_shortfall\n";
const detail = "trial,stock,demand,filled,shortfall,remaining\n";

test("stock and demand boundaries are inclusive in both formats", () => {
  for (const stock of [0, 1, 599, 600, 10000]) {
    const report = { stock, trials: 2, monthly: true };
    const filled = Math.min(stock, 600);
    const short = 600 - filled;
    const rows = [
      [1, stock, 0, 0, 0, stock],
      [2, stock, 600, filled, short, stock - filled],
    ];
    validateInventory(Buffer.from(detail + rows.join("\n") + "\n"), report);
    validateInventory(
      Buffer.from(summary + [stock, 2, Number(short > 0), short] + "\n"),
      { ...report, monthly: false },
    );
  }
});

test("accept only the job's unsigned decimal syntax and exact columns", () => {
  const report = { stock: 0, trials: 1, monthly: false };
  for (const cell of [
    "",
    "00",
    "-0",
    "+0",
    " 0",
    "0.0",
    "0e1",
    '"0"',
    "０",
    "0\u0000",
    "0,0",
    "9".repeat(900),
  ]) {
    assert.throws(
      () =>
        validateInventory(
          Buffer.from(summary + "0,1,0," + cell + "\n"),
          report,
        ),
      /Unexpected inventory report/,
    );
  }
});

test("one incorrect balance, even on the last row, rejects the entire file", () => {
  const report = { stock: 20, trials: 2, monthly: true };
  const start = detail + "1,20,25,20,5,0\n";
  for (const row of [
    "2,20,25,20,0,0", // unreported shortage
    "2,20,10,10,0,0", // unreported remaining stock
    "2,20,15,10,5,10", // balances agree but available inventory went unused
    "2,21,25,21,4,0", // different stock
    "2,20,10,10,0,10,0", // extra column
  ]) {
    assert.throws(
      () => validateInventory(Buffer.from(start + row + "\n"), report),
      /Unexpected inventory report/,
    );
  }
});
