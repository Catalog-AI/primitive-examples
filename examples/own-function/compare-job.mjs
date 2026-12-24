// Optional next step after worker.test.mjs. Use Node 24.24 or later on the 24.x
// line, with @primitivesystemsdev/sdk@0.2.2 already installed for this directory.
//
//   node --test compare-job.mjs
//
// One buildReport runs three ways: a direct call, the saved local worker and the
// SDK job. The job runs in this process. Nothing is submitted or deployed, so
// this does not test hosted behavior.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { hash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import job from "./src/latency.ts";
import { buildReport } from "./src/report.ts";

const sample = readFileSync(new URL("./sample.json", import.meta.url), "utf8");
/** @type {Parameters<typeof buildReport>[0]} */
const input = JSON.parse(sample);

// Written by hand, so a wrong calculation cannot supply its own expected answer.
const expected = '{"region":"São Paulo","requests":20,"p95Ms":260,"overBudget":2}';

/** @param {unknown} value */
async function runJob(value, signal = new AbortController().signal) {
  const unexpected = () => assert.fail("The report should only return a value.");
  return job.run(job.input.parse(value), {
    runId: "run_local", attemptId: "attempt_local", attempt: 1, signal,
    log: unexpected, progress: unexpected, artifacts: { put: unexpected, commit: unexpected },
  });
}

// Generate and run the worker in a temporary directory with its own report.ts.
/** @param {import("node:test").TestContext} t */
function runWorker(t) {
  const cwd = mkdtempSync(join(tmpdir(), "compare job "));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, "src"));
  copyFileSync(new URL("./src/report.ts", import.meta.url), join(cwd, "src/report.ts"));

  /** @param {string[]} args @param {string} [stdin] */
  function run(args, stdin) {
    const child = spawnSync(process.execPath, args, {
      cwd, input: stdin, env: { TEMP: cwd, TMPDIR: cwd }, encoding: "utf8", timeout: 10_000,
    });
    assert.ifError(child.error);
    assert.equal(child.status, 0, child.stderr);
    return child.stdout;
  }

  const worker = "first-job/worker.mjs";
  const init = fileURLToPath(new URL("../first-worker.mjs", import.meta.url));
  run([init, "--init", "--from", "./src/report.ts#buildReport"]);
  run([worker, "request", "sample-1"], sample);
  const receipt = JSON.parse(run([worker, "work-next"]));
  return { receipt, output: run([worker, "result", "sample-1"]) };
}

test("260 ms is the 19th of 20 durations, counted without sorting", () => {
  assert.equal(input.durationsMs.length, 20);
  assert.equal(input.durationsMs.filter(ms => ms < 260).length, 18);
  assert.equal(input.durationsMs.filter(ms => ms <= 260).length, 19);
});

test("the direct call, local worker and SDK job return the same JSON", async t => {
  assert.equal(JSON.stringify(buildReport(input)), expected);
  assert.equal(JSON.stringify(await runJob(input)), expected);

  const { receipt, output } = runWorker(t);
  assert.equal(output, expected + "\n");

  // "ã" takes two bytes in UTF-8, so there is one more byte than characters.
  assert.equal(expected.length, 63);
  assert.equal(Buffer.byteLength(expected), 64);
  assert.deepEqual(receipt, {
    id: "sample-1", status: "succeeded", bytes: 64, sha256: hash("sha256", expected),
  });
});

test("the CLI manifest names the same job, limits and required fields", () => {
  const { inputSchema, ...limits } = JSON.parse(
    readFileSync(new URL("./src/latency.json", import.meta.url), "utf8"),
  );
  const { name, timeoutSeconds, maxAttempts } = job;
  assert.deepEqual(limits, { name, timeoutSeconds, maxAttempts });
  assert.deepEqual(inputSchema.required.toSorted(), Object.keys(input).toSorted());
  assert.equal(inputSchema.additionalProperties, false);
});

test("the job accepts its smallest and largest inputs", async () => {
  assert.deepEqual(
    await runJob({ region: "é", budgetMs: 0, durationsMs: [0] }),
    { region: "é", requests: 1, p95Ms: 0, overBudget: 0 },
  );
  const region = "é".repeat(100);
  assert.deepEqual(
    await runJob({ region, budgetMs: 3_600_000, durationsMs: Array(1_000).fill(3_600_000) }),
    { region, requests: 1_000, p95Ms: 3_600_000, overBudget: 0 },
  );
});

test("the job rejects invalid input with one fixed message", () => {
  const invalid = [
    undefined, null, "private-value", [], {}, { budgetMs: 200, durationsMs: [260] },
    { ...input, extra: "private-value" },
    ...[7, "", " \n", "x".repeat(101)].map(region => ({ ...input, region })),
    ...["200", null, -1, NaN, Infinity, 3_600_001].map(budgetMs => ({ ...input, budgetMs })),
    ...["260", [], Array(1), Array(1_001).fill(1), ["private-value"], [null], [-1], [NaN], [3_600_001]]
      .map(durationsMs => ({ ...input, durationsMs })),
  ];
  for (const value of invalid) {
    // An exact message match shows that no part of the input was echoed.
    assert.throws(() => job.input.parse(value), {
      name: "Error",
      message: "Expected only region (1-100 characters, not blank), budgetMs and 1-1000 durationsMs, with times from 0 to 3600000",
    });
  }
});

test("a job cancelled before the calculation returns no report", async () => {
  const reason = new Error("cancelled locally");
  await assert.rejects(runJob(input, AbortSignal.abort(reason)), error => error === reason);
});
