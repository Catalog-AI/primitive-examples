import assert from "node:assert/strict";
import { hash } from "node:crypto";
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import inventory from "../jobs/inventory.ts";
import batch from "../jobs/inventory-batch.ts";
import manifest from "../jobs/inventory-batch.json" with { type: "json" };
import { assembleForecast } from "./assemble-forecast.mjs";

const full = process.argv[2] === "--full";
assert.deepEqual(process.argv.slice(2), full ? ["--full"] : []);
const inputs = Array.from({ length: full ? 120 : 5 }, (_, index) => ({
  seed: full ? 41 + index : [41, 41, 42, 43, 41][index],
  stock: 300,
  trials: 100000,
}));
const chunkSize = full ? 5 : 2;
const serialized = JSON.stringify({ inputs });
// Use the pinned deployed model digest in a real application.
const model = hash(
  "sha256",
  readFileSync(new URL("../jobs/inventory.ts", import.meta.url)),
);
const version = hash("sha256", JSON.stringify([model, inputs, chunkSize]));
const plan = { version, inputs, chunkSize };

for (const key of ["name", "timeoutSeconds", "maxAttempts"])
  assert.equal(batch[key], manifest[key]);
const row = inputs[0];
for (const invalid of [
  [],
  Array(121).fill(row),
  [{ ...row, trials: 100001 }],
  [{ ...row, seed: 0 }],
  [{ ...row, owner: "ignored" }],
])
  assert.throws(() => batch.input.parse({ inputs: invalid }));
assert.throws(() => batch.input.parse({ inputs, team: 1 }));
const parsed = batch.input.parse({ inputs });
await assert.rejects(batch.run(parsed, { signal: AbortSignal.abort() }), {
  name: "AbortError",
});
const stop = new AbortController();
await assert.rejects(
  batch.run(parsed, {
    signal: stop.signal,
    progress: async () => stop.abort(),
  }),
  { name: "AbortError" },
);

const signal = new AbortController().signal;
async function measure(run) {
  const start = performance.now();
  const cpu = process.cpuUsage();
  const value = await run();
  const used = process.cpuUsage(cpu);
  return {
    value,
    cpuMs: Math.round((used.user + used.system) / 1000),
    elapsedMs: Math.round(performance.now() - start),
  };
}

// A local job call, without submission, scheduling, billing or a remote worker.
let done = 0;
const single = await measure(() =>
  batch.run(parsed, {
    signal,
    progress: async (percent) => {
      assert.ok(percent > done && percent <= 100);
      done = percent;
    },
  }),
);
assert.equal(done, 100);
const complete = assembleForecast({ ...plan, chunkSize: inputs.length }, [
  { start: 0, version, rows: single.value.rows },
]);
assert.equal(complete.complete, true);
assert.deepEqual(
  complete.totals,
  full
    ? { trials: 12000000, stockouts: 5922973, totalShortfall: 158863238 }
    : { trials: 500000, stockouts: 246934, totalShortfall: 6609159 },
);

// A consumer processes the same whole inputs. Delivery order is arbitrary.
async function compute(start) {
  const rows = [];
  for (
    let index = start;
    index < Math.min(start + chunkSize, inputs.length);
    index++
  ) {
    const input = inventory.input.parse(inputs[index]);
    const output = await inventory.run(input, {
      signal,
      progress: async () => {},
    });
    rows.push({ index, seed: input.seed, stock: input.stock, ...output });
  }
  return { version, start, rows };
}
const gap = full ? 35 : 2;
const repeated = full ? 80 : 0;
const chunks = await measure(async () => {
  const arrivals = [];
  for (let start = inputs.length - 1; start >= 0; start--)
    if (start % chunkSize === 0 && start !== gap)
      arrivals.push(await compute(start));
  arrivals.push(await compute(repeated));
  const raw = arrivals.flatMap((part) => part.rows);
  const naive = {
    rows: raw.length,
    positions: new Set(raw.map((r) => r.index)).size,
    trials: raw.reduce((n, r) => n + r.trials, 0),
    stockouts: raw.reduce((n, r) => n + r.stockouts, 0),
  };
  assert.equal(naive.rows, inputs.length);
  assert.equal(naive.trials, complete.totals.trials);
  assert.notEqual(naive.stockouts, complete.totals.stockouts);
  const partial = assembleForecast(plan, arrivals);
  assert.deepEqual(partial, { complete: false, missing: [gap] });
  arrivals.push(await compute(gap));
  assert.deepEqual(assembleForecast(plan, arrivals), complete);
  return { naive, missingStarts: partial.missing };
});
const timing = ({ cpuMs, elapsedMs }) => ({ cpuMs, elapsedMs });
console.log(
  JSON.stringify(
    {
      local: process.version,
      inputBytes: Buffer.byteLength(serialized),
      beforeRecovery: chunks.value,
      afterRecovery: complete.totals,
      orderedRowsMatch: true,
      single: timing(single),
      chunksWithOneRetry: timing(chunks),
    },
    null,
    2,
  ),
);
