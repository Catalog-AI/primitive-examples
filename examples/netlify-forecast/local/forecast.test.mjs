import assert from "node:assert/strict";
import { test } from "node:test";
import { forecast } from "./forecast.ts";

// The loop from stock-year.ts without the yield and abort check. Returns running
// totals, so totals[n] is the expected stockout count for an n-year run.
function referenceTotals(seed, reserve, years) {
  let state = BigInt(seed);
  let stockouts = 0;
  const totals = [0];
  for (let year = 0; year < years; year++) {
    let stock = reserve;
    let short = false;
    for (let day = 0; day < 365; day++) {
      state = BigInt.asUintN(64, state * 6364136223846793005n + 1442695040888963407n);
      stock += 10 - Math.floor(Number(state >> 32n) * 21 / 4294967296);
      if (stock < 0) short = true;
    }
    if (short) stockouts++;
    totals.push(stockouts);
  }
  return totals;
}

async function check(seed, reserve, years, stockouts) {
  const actual = await forecast({ seed, reserve, years }, new AbortController().signal);
  assert.deepEqual(actual, { seed, reserve, years, stockouts });
}

test("matches the reference at seed and reserve edges", async () => {
  const seeds = [1, 2, 65535, 65536, 65537, 123456789, 2147418112, 2147483646];
  const checks = [];
  for (const seed of seeds) {
    for (const reserve of [0, 1, 100, 250, 3650]) {
      const totals = referenceTotals(seed, reserve, 40);
      for (const years of [1, 2, 40]) {
        checks.push(check(seed, reserve, years, totals[years]));
      }
    }
  }
  await Promise.all(checks);
});

test("matches the outcome of each individual year", async () => {
  const checks = [];
  for (const seed of [1, 987654321, 2147483646]) {
    const totals = referenceTotals(seed, 100, 60);
    for (let years = 1; years <= 60; years++) {
      checks.push(check(seed, 100, years, totals[years]));
    }
  }
  await Promise.all(checks);
});

test("matches the exact reserve at which a year stops running short", async () => {
  const checks = [];
  for (const seed of [1, 42, 2147483646]) {
    for (let reserve = 0; reserve <= 400; reserve++) {
      checks.push(check(seed, reserve, 1, referenceTotals(seed, reserve, 1)[1]));
    }
  }
  await Promise.all(checks);
});

test("carries state across block boundaries", async () => {
  const totals = referenceTotals(20260719, 120, 20001);
  for (const years of [9999, 10000, 10001, 20000, 20001]) {
    await check(20260719, 120, years, totals[years]);
  }
});

test("checks for cancellation once per 10,000-year block", async () => {
  for (const [years, expected] of [[1, 1], [10000, 1], [10001, 2], [20001, 3]]) {
    let checks = 0;
    await forecast({ seed: 7, reserve: 50, years }, { throwIfAborted() { checks++; } });
    assert.equal(checks, expected, `${years} years`);
  }
});

test("rejects with the abort reason", async t => {
  const input = { seed: 7, reserve: 50, years: 200000 };
  const reason = new Error("cancelled");
  const isReason = error => error === reason;

  await t.test("already aborted", async () => {
    await assert.rejects(forecast(input, AbortSignal.abort(reason)), isReason);
  });

  await t.test("aborted during the first yield", async () => {
    const controller = new AbortController();
    const run = forecast({ ...input, years: 1 }, controller.signal);
    controller.abort(reason);
    await assert.rejects(run, isReason);
  });

  await t.test("aborted between blocks", async () => {
    const controller = new AbortController();
    let checks = 0;
    const signal = {
      throwIfAborted() {
        controller.signal.throwIfAborted();
        // Abort from a separate task once the first block has been admitted.
        if (++checks === 1) setTimeout(() => controller.abort(reason), 0);
      },
    };
    await assert.rejects(forecast(input, signal), isReason);
    assert.ok(checks >= 1 && checks < 20, `stopped after ${checks} blocks`);
  });
});

test("an ordinary worker gets the reference answer without an abort signal", async () => {
  const input = { seed: 41, reserve: 100, years: 100000 };
  assert.deepEqual(await forecast(input), { ...input, stockouts: 37144 });
});

test("reject a bad job before spending time on the calculation", async () => {
  const input = { seed: 41, reserve: 100, years: 100 };
  for (const bad of [null, [], 0, {}, { ...input, id: 1 }, { years: 100, seed: 1 },
    { ...input, seed: 0 }, { ...input, seed: 2147483647 }, { ...input, reserve: -1 },
    { ...input, reserve: 3651 }, { ...input, years: 100000001 }, { ...input, years: 0 },
    { ...input, years: 0.5 }, { ...input, years: "1" }]) {
    await assert.rejects(forecast(bad), /seed, reserve/);
  }
});
