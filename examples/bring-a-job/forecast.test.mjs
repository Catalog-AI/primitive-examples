import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { forecast } from "./forecast.ts";
import { localForecastGET } from "./forecast-local.ts";

const valid = { seed: 1, stock: 311, trials: 2 };
const maxSeed = 2147483646;
const readSample = () => JSON.parse(readFileSync(new URL("./forecast-sample.json", import.meta.url), "utf8"));

// Recompute the documented formula with exact integers.
function reference({ seed, stock, trials }) {
  let state = BigInt(seed);
  let stockouts = 0;
  let totalShortfall = 0;
  for (let trial = 0; trial < trials; trial++) {
    let demand = 0n;
    for (let day = 0; day < 30; day++) {
      state = state * 48271n % 2147483647n;
      demand += state * 21n / 2147483647n;
    }
    const shortfall = Number(demand) - stock;
    if (shortfall > 0) {
      stockouts++;
      totalShortfall += shortfall;
    }
  }
  return { trials, stockouts, totalShortfall };
}

test("matches worked results, including stock equal to demand", () => {
  // Seed 1 gives monthly demand of 357, then 311. The maximum seed is -1 modulo
  // 2147483647, so each day's demand d becomes 20 - d and the months are 243, then 289.
  for (const [seed, stock, trials, stockouts, totalShortfall] of [
    [1, 0, 1, 1, 357],
    [1, 0, 2, 2, 668],
    [1, 310, 2, 2, 48],
    [1, 311, 2, 1, 46],
    [1, 356, 2, 1, 1],
    [1, 357, 2, 0, 0],
    [maxSeed, 0, 1, 1, 243],
    [maxSeed, 0, 2, 2, 532],
    [maxSeed, 242, 2, 2, 48],
    [maxSeed, 243, 2, 1, 46],
    [maxSeed, 288, 2, 1, 1],
    [maxSeed, 289, 2, 0, 0],
  ]) {
    assert.deepEqual(forecast({ seed, stock, trials }), { trials, stockouts, totalShortfall },
      `seed ${seed}, stock ${stock}, trials ${trials}`);
  }
});

test("matches exact integer arithmetic for the shop sample", () => {
  const sample = readSample();
  assert.deepEqual(forecast(sample), reference(sample));
});

test("accepts the maximum stock and trials", () => {
  // Monthly demand cannot exceed 30 * 20 = 600.
  assert.deepEqual(forecast({ seed: maxSeed, stock: 10000, trials: 1000000 }),
    { trials: 1000000, stockouts: 0, totalShortfall: 0 });
});

test("repeats the same JSON result without changing the input", () => {
  const input = Object.freeze(readSample());
  const first = forecast(input);
  forecast(valid);
  assert.equal(JSON.stringify(forecast(input)), JSON.stringify(first));
  assert.deepEqual(JSON.parse(JSON.stringify(first)), first);
  assert.deepEqual(input, readSample());
});

test("rejects anything except a plain object with the three fields", () => {
  class Input { seed = 1; stock = 311; trials = 2; }
  for (const value of [
    undefined, null, true, 1, "{}", [], [1, 311, 2], {}, () => valid,
    new Input(), Object.create(valid),
    { ...valid, note: "extra" }, { ...valid, [Symbol("extra")]: 1 },
    { seed: 1, stock: 311, trial: 2 },
    JSON.parse('{"seed":1,"stock":311,"trials":2,"__proto__":{}}'),
  ]) assert.throws(() => forecast(value), /^Error: Use /);
  for (const key of Object.keys(valid)) {
    const { [key]: _, ...missing } = valid;
    assert.throws(() => forecast(missing), /^Error: Use exactly three fields/, `missing ${key}`);
  }
});

test("rejects wrong types and values outside the bounds", () => {
  for (const [key, min, max] of [["seed", 1, maxSeed], ["stock", 0, 10000], ["trials", 1, 1000000]]) {
    for (const value of [min - 1, max + 1, 1.5, NaN, Infinity, -Infinity, "1", 1n, true, null, undefined, [1]]) {
      assert.throws(() => forecast({ ...valid, [key]: value }), new RegExp(`^Error: Use a whole .*${key}`),
        `${key}: ${String(value)}`);
    }
  }
});

test("read the completed sample after the worker and its disk are gone", async t => {
  const cwd = mkdtempSync(join(tmpdir(), "forecast-test-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const cli = fileURLToPath(new URL("../first-worker.mjs", import.meta.url));
  const pack = fileURLToPath(new URL("./export-local.mjs", import.meta.url));
  const node = (args, input, dir = cwd) => execFileSync(process.execPath, args, {
    cwd: dir, input, timeout: 15000, env: { FORECAST_DEMO_OWNER: "shop-a" },
  });
  node([cli, "--init", "--forecast"]);
  const worker = join(cwd, "forecast-worker");
  const run = join(worker, "first-job/worker.mjs");
  const input = readFileSync(join(worker, "sample.json"));
  node([run, "request", "demo-1"], input);
  node([run, "work-next", "--id", "demo-1"]);
  node([cli, "--stage-job", "demo-1", "measure", "review"], input, worker);
  node([cli, "--compare-job", "forecast-worker/review"], input);
  const preview = node([pack], node([run, "result", "demo-1"]));
  const record = readFileSync(join(worker, "local.json"), "utf8");
  rmSync(worker, { recursive: true });

  const owner = { owner: "shop-a", stock: 350 };
  const request = new Request("https://app.invalid/api/forecast-demo?owner=shop-a");
  async function expect(access, text, code, body) {
    const GET = localForecastGET(text, async () => access);
    const response = await GET(request);
    assert.equal(response.status, code);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    assert.deepEqual(await response.json(), body);
  }
  const answer = { status: "local", result: { trials: 10000, stockouts: 623, totalShortfall: 9774 } };
  assert.deepEqual(JSON.parse(preview), answer);
  await expect(owner, record, 200, answer);
  await expect(null, record, 404, { status: "missing" });
  await expect({ ...owner, owner: "shop-b" }, record, 404, { status: "missing" });
  await expect({ ...owner, stock: 351 }, record, 409, { status: "stale" });
  const copy = JSON.parse(record);
  for (const invalid of [undefined, { ...copy, input: copy.input.trim() },
    { ...copy, answer: { ...copy.answer, stockouts: 624 } }]) {
    await expect(owner, JSON.stringify(invalid), 503, { status: "unverified" });
  }
});
