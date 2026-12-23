import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { prepare } from "./compare.mjs";
import { encodeFile } from "./jobs/engine/projectData.ts";
import { forecast, parse } from "./jobs/forecast.ts";

const demo = JSON.parse(readFileSync(new URL("./demo.fcast.json", import.meta.url), "utf8"));
const sample = { ...demo, numberOfSimulations: 1000 };

test("fixed staffing burns 40 tasks in 10 weeks, including with an S-curve in the file", () => {
  const project = {
    ...sample, minContributors: 4, totalContributors: 4, numberOfTasks: 40,
    tpSamples: [4], ltSamples: [], risks: [], splitRateSamples: [],
  };
  const input = prepare(encodeFile(project), []);
  assert.deepEqual(forecast(input, 4), { maxContributors: 4, p50Weeks: 10, p85Weeks: 10 });
  assert.equal(input.sCurveSize, 20);
});

test("in-progress plans use remaining work and omit free text", () => {
  const text = encodeFile({
    ...sample, startDate: "2026-01-01", currentDate: "2026-02-01",
    completedTasks: 100, remainingTasks: 260,
  });
  const input = prepare("\uFEFF" + text, [5]);
  assert.equal(input.numberOfTasks, 260);
  assert.deepEqual(input.ltSamples, []);
  assert.equal(input.sCurveSize, 10);
  assert.deepEqual(input.risks, [{ likelihood: 30, lowImpact: 10, highImpact: 40 }]);
  assert.doesNotMatch(JSON.stringify(input), /Synthetic|Rework|2026-/);
  assert.throws(() => prepare(encodeFile({ ...JSON.parse(text), remainingTasks: 0 }), []));
});

test("reject unsupported scenarios before starting the engine", () => {
  const input = prepare(encodeFile(sample), [5]);
  for (const change of [
    { numberOfSimulations: 1 }, { numberOfSimulations: 100001 }, { tpSamples: [0, 1] },
    { caps: [1] }, { caps: [2.05] }, { caps: [4, 4] }, { caps: [2, 3, 4, 5, 6, 7, 8, 9, 10] },
    { numberOfTasks: 10000 }, { projectName: "unwanted" }, { risks: sample.risks },
  ]) assert.throws(() => parse({ ...input, ...change }), JSON.stringify(change));
});

test("preview is read-only and a new comparison resumes only matching cases", t => {
  const cwd = mkdtempSync(join(tmpdir(), "forecast-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const write = data => writeFileSync(join(cwd, "plan.fcast.json"), encodeFile(data));
  function run(...args) {
    return execFileSync(process.execPath, [import.meta.dirname + "/compare.mjs", ...args],
      { cwd, encoding: "utf8", timeout: 15000 }).trim().split("\n").map(line => JSON.parse(line));
  }
  write(sample);
  assert.deepEqual(run("--input", "plan.fcast.json", "5"), [prepare(encodeFile(sample), [5])]);
  assert.equal(existsSync(join(cwd, "project-forecast.sqlite")), false);
  const first = run("plan.fcast.json", "5");
  assert.deepEqual(first.map(row => row.reused), [false, false]);
  const next = run("plan.fcast.json", "6", "5");
  assert.deepEqual(next.map(row => row.reused), [true, false, true]);
  assert.deepEqual(next.map(row => row.p85Weeks), [94, 68, 78]);
  write({ ...sample, numberOfTasks: sample.numberOfTasks + 1 });
  assert.deepEqual(run("plan.fcast.json", "5").map(row => row.reused), [false, false]);
});
