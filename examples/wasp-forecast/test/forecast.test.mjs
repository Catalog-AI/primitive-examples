import assert from "node:assert/strict";
import { test } from "node:test";
import { local, sample } from "../dist/local.js";
import { hosted } from "../dist/hosted.js";
import job from "../dist/jobs/demand-forecast.js";
import manifest from "../jobs/demand-forecast.json" with { type: "json" };
import { service } from "./service.mjs";

const input = sample("2026-12-21");
const intent = { id: "demo", input, runId: null };
const expected = { seed: 20261221, p50: 2904, p90: 2925 };

test("independent thread and job match a fixed result, including a constant series", async () => {
  for (const field of ["name", "maxAttempts", "timeoutSeconds"]) {
    assert.equal(job[field], manifest[field]);
  }
  assert.deepEqual(await local.step(intent), { state: "ready", result: expected });
  assert.deepEqual(await job.run(job.input.parse(input)), expected);
  const constant = { ...input, units: Array(28).fill(10) };
  assert.deepEqual(await job.run(constant), { seed: input.seed, p50: 280, p90: 280 });
  for (const invalid of [
    { ownerId: "x" },
    { units: [1] },
    { seed: 0 },
    { units: Array(28).fill(-1) },
  ]) {
    assert.throws(() => job.input.parse({ ...input, ...invalid }));
  }
});

test("lost receipt survives client recreation, then GET only", async (t) => {
  const { config, values, close } = await service();
  t.after(close);
  await assert.rejects(hosted(config).step(intent), { code: "UNREACHABLE" });
  const receipt = await hosted(config).step(intent);
  assert.deepEqual(receipt, { state: "pending", runId: "run_0" });
  assert.deepEqual(await hosted(config).step({ ...intent, runId: receipt.runId }), {
    state: "ready",
    result: expected,
  });
  assert.deepEqual(
    values.posts,
    Array(2).fill({
      key: "forecast:demo",
      body: JSON.stringify({ input }),
    }),
  );
  assert.equal(values.runs.size, 1);
  assert.equal(values.gets, 1);

  const run = values.runs.get("forecast:demo");
  for (const invalid of [
    { id: "other" },
    { job: "other" },
    { versionId: "other" },
    { status: "failed" },
    { output: null },
    { output: { ...expected, seed: 123 } },
  ]) {
    values.runs.set("forecast:demo", { ...run, ...invalid });
    assert.deepEqual(await hosted(config).step({ ...intent, runId: receipt.runId }), {
      state: "stopped",
    });
  }
  assert.equal(values.posts.length, 2);
});

test("explicit choice, scope and active version are required before submit", async (t) => {
  const { config, values, close } = await service();
  t.after(close);
  assert.equal(hosted({ ...config, FORECAST_HOSTED: "off" }), undefined);
  assert.equal(hosted({ ...config, JOBS_API_URL: config.JOBS_API_URL + "/v1" }), undefined);
  for (const key of [
    "FORECAST_WORKSPACE_ID",
    "FORECAST_PROJECT_ID",
    "FORECAST_ENVIRONMENT",
    "FORECAST_VERSION_ID",
  ]) {
    assert.deepEqual(await hosted({ ...config, [key]: "other" }).step(intent), {
      state: "stopped",
    });
  }
  assert.equal(values.posts.length, 0);
});

test("a recovered receipt for an unapproved version permits only a read on recheck", async (t) => {
  const { config, values, close } = await service();
  t.after(close);
  await assert.rejects(hosted(config).step(intent), { code: "UNREACHABLE" });
  // The active version changed around admission, then the approved one was restored.
  values.runs.get("forecast:demo").versionId = "ver_other";
  const receipt = await hosted(config).step(intent);
  assert.deepEqual(receipt, { state: "stopped", runId: "run_0" });
  assert.deepEqual(await hosted(config).step({ ...intent, runId: receipt.runId }), {
    state: "stopped",
  });
  assert.equal(values.posts.length, 2);
  assert.equal(values.gets, 1);
});
