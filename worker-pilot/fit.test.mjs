import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { assess, limits } from "./model.mjs";

const example = JSON.parse(
  readFileSync(new URL("./example.json", import.meta.url)),
);
const cli = fileURLToPath(new URL("./fit.mjs", import.meta.url));
const run = (input, ...flags) =>
  spawnSync(process.execPath, [cli, "--stdin", ...flags], {
    input,
    encoding: "utf8",
  });

function small() {
  const s = structuredClone(example);
  s.peak = {
    runs: 1,
    deadlineSeconds: 900,
    spacingSeconds: 3600,
    workSeconds: 5,
  };
  s.month = { days: 30, firstTry: 1, recovered: 0, exhausted: 0 };
  s.attempt = {
    timeoutSeconds: 600,
    maxAttempts: 2,
    successSeconds: 5,
    failedSeconds: 2,
    failuresBeforeRecovery: 1,
  };
  s.workspace = {
    deployedBytes: 200000,
    storedBytes: 80000,
    dailyDownloadBytes: 80000,
  };
  s.comparison = {
    repairedPeakSeconds: 1300,
    avoidableMonthlyCents: 1,
    extraMonthlyCents: 0,
  };
  for (const key of Object.keys(s.checks)) s.checks[key] = true;
  return s;
}

test("a six-run burst misses its deadline even though the backlog fits", () => {
  const r = assess(example);
  assert.equal(r.decision, "Keep the current path");
  assert.equal(r.peak.bestSeconds, 4320);
  assert.equal(r.peak.minimumSlots, 2);
  assert.equal(r.peak.minimumSteadySlots, 1);
  assert.equal(r.peak.unfinishedLimitOverflow, 0);
  assert.equal(r.peak.stageForFirstTrySuccess, 1);
  assert.equal(r.bill.failedLaunches, 6);
  assert.equal(r.bill.successfulRuns, 119);
  assert.equal(r.bill.failedLaunchMicroUsd, 258000);
  assert.equal(r.bill.monthlyMicroUsd, 9183000);
  assert.equal(r.bill.initialHoldMicroUsd, 1152000);
  assert.equal(r.bill.cashDeltaMicroUsd, null);
});

test("calculate slots for indivisible jobs, cadence and admission independently", () => {
  const s = small();
  s.month.firstTry = 40;
  s.peak = {
    runs: 12,
    deadlineSeconds: 100,
    spacingSeconds: 300,
    workSeconds: 60,
  };
  s.attempt.successSeconds = 70;
  let r = assess(s);
  assert.equal(r.peak.minimumSlots, 12);
  assert.equal(r.peak.minimumSteadySlots, 3);
  assert.equal(r.peak.stageForFirstTrySuccess, 2);
  assert.equal(r.peak.unfinishedLimitOverflow, 2);
  assert.equal(r.bill.initialHoldMicroUsd, 1320000);
  s.peak.deadlineSeconds = 59;
  r = assess(s);
  assert.equal(r.peak.minimumSlots, null);
  assert.ok(r.blocked.some((reason) => reason.includes("queue")));
});

test("queue start must be strictly before expiry and backlog includes active jobs", () => {
  const s = small();
  s.month.firstTry = s.peak.runs = 7;
  s.attempt.successSeconds = s.peak.workSeconds = 600;
  assert.equal(assess(s).peak.stageForFirstTrySuccess, 1);
  s.peak.workSeconds = 599;
  assert.equal(assess(s).peak.stageForFirstTrySuccess, 0);
  s.month.firstTry = s.peak.runs = 11;
  s.peak.workSeconds = 60;
  assert.equal(assess(s).peak.stageForFirstTrySuccess, 1);
});

test("monthly successful work can saturate a project even when each peak fits", () => {
  const s = small();
  s.month.firstTry = 1_000_000;
  assert.ok(
    assess(s).blocked.includes("Monthly work exceeds project capacity."),
  );
});

test("elapsed estimates flag timing risks without changing the optimistic floor or bill", () => {
  const s = small();
  s.month.firstTry = s.peak.runs = 4;
  s.comparison.avoidableMonthlyCents = 100000;
  s.attempt.successSeconds = 240;
  let r = assess(s);
  assert.equal(r.peak.bestSeconds, 20);
  assert.equal(r.bill.monthlyMicroUsd, 96000);
  assert.deepEqual(r.blocked, []);
  assert.equal(r.decision, "Resolve the open checks");
  assert.ok(r.review.some((reason) => reason.includes("peak deadline")));
  s.attempt.successSeconds = 100;
  s.attempt.failedSeconds = 300;
  s.month.recovered = 2;
  assert.equal(assess(s).review.length, 0); // Both recoveries can be outside the peak.
  s.month.firstTry = 2;
  assert.ok(
    assess(s).review.some((reason) => reason.includes("peak deadline")),
  );
  s.month.recovered = 0;
  s.month.firstTry = 4;
  s.peak.spacingSeconds = 400;
  assert.ok(assess(s).review.some((reason) => reason.includes("interval")));
  s.peak.deadlineSeconds = s.peak.spacingSeconds = 6000;
  s.attempt.timeoutSeconds = 1600;
  s.attempt.successSeconds = 1200;
  assert.ok(assess(s).review.some((reason) => reason.includes("queue expiry")));
});

test("monthly occupancy counts failures without charging time minimums as occupancy", () => {
  const s = small();
  s.comparison.avoidableMonthlyCents = 1000000;
  s.peak.deadlineSeconds = s.peak.spacingSeconds = 4000;
  s.month.firstTry = 0;
  s.month.recovered = 1000;
  s.attempt.timeoutSeconds = 1800;
  s.attempt.successSeconds = 1200;
  s.attempt.failedSeconds = 1450;
  assert.ok(
    assess(s).review.some((reason) => reason.includes("monthly capacity")),
  );
  s.attempt.successSeconds = 5;
  s.attempt.failedSeconds = 2;
  s.month.recovered = 30000;
  assert.ok(
    !assess(s).review.some((reason) => reason.includes("monthly capacity")),
  );
  s.attempt.timeoutSeconds = 5;
  assert.ok(
    assess(s).review.some((reason) => reason.includes("attempt timeout")),
  );
});

test("meter rounds per launch and keeps the reservation separate", () => {
  const s = small();
  const r = assess(s);
  assert.equal(r.bill.holdPerRunMicroUsd, 132000);
  assert.equal(r.bill.monthlyMicroUsd, 6000);
  assert.equal(r.bill.cashDeltaMicroUsd, -4000);
  s.month.recovered = 1;
  s.attempt.successSeconds = 60.001;
  assert.equal(assess(s).bill.monthlyMicroUsd, (61 * 2 + 60) * 100);
  s.month.exhausted = 1;
  assert.equal(assess(s).bill.monthlyMicroUsd, (61 * 2 + 60 * 3) * 100);
  assert.equal(assess(s).bill.cashDeltaMicroUsd, null);
});

test("apply the charge ceiling per run, in attempt order", () => {
  const s = small();
  s.month.recovered = 1;
  s.attempt.failedSeconds = 1500;
  const r = assess(s);
  assert.equal(r.bill.monthlyMicroUsd, (60 + 1320) * 100);
  assert.equal(r.bill.failedLaunchMicroUsd, 1320 * 100);
  s.attempt.maxAttempts = 3;
  s.attempt.failuresBeforeRecovery = 2;
  s.attempt.failedSeconds = 100.5;
  assert.equal(assess(s).bill.monthlyMicroUsd, (60 + 101 * 2 + 60) * 100);
});

test("respect exact byte, file and workspace limits", () => {
  const s = small();
  for (const group of [s.size, s.workspace]) {
    for (const key of Object.keys(group)) group[key] = limits[key];
  }
  assert.deepEqual(assess(s).blocked, []);
  for (const group of [s.size, s.workspace]) {
    for (const key of Object.keys(group)) {
      group[key]++;
      assert.equal(assess(s).blocked.length, 1, key);
      group[key]--;
    }
  }
});

test("a solved problem, a failed check and an unknown check give different evidence", () => {
  const s = small();
  assert.equal(assess(s).decision, "Consider a controlled comparison");
  s.checks.recoveryPassed = null;
  assert.equal(assess(s).bill.cashDeltaMicroUsd, null);
  assert.equal(assess(s).decision, "Resolve the open checks");
  s.checks.recoveryPassed = false;
  assert.equal(assess(s).decision, "Keep the current path");
  s.checks.problemAfterRepair = false;
  assert.ok(
    assess(s).blocked.some((reason) => reason.includes("already solves")),
  );
  s.checks.outputMatched = false;
  assert.equal(assess(s).bill.cashDeltaMicroUsd, null);
});

test("inconsistent counts, out-of-policy configuration and partial profiles fail closed", () => {
  for (const change of [
    (s) => (s.month.firstTry = 0),
    (s) => (s.attempt.timeoutSeconds = 3601),
    (s) => (s.attempt.maxAttempts = 4),
    (s) => {
      s.attempt.maxAttempts = 1;
      s.month.recovered = 1;
    },
    (s) => (s.peak.workSeconds = 10),
    (s) => (s.workspace.deployedBytes = 0),
    (s) => (s.workspace.storedBytes = 1),
    (s) => (s.month.recovered = -1),
    (s) => (s.comparison.extraMonthlyCents = 0.5),
    (s) => delete s.checks.dataApproved,
  ]) {
    const s = small();
    change(s);
    assert.throws(() => assess(s));
  }
});

test("share output omits numbers, free text and input fragments, including failures", () => {
  const value = JSON.stringify(example);
  const shared = run(value, "--share");
  assert.equal(shared.status, 0);
  assert.match(shared.stdout, /Keep the current path/);
  assert.doesNotMatch(shared.stdout, /[0-9]|USD|\.json/);
  assert.equal(JSON.parse(run(value, "--json").stdout).peak.bestSeconds, 4320);
  for (const bad of [
    "PRIVATE",
    '{"PRIVATE":42}',
    "PRIVATE".repeat(3000),
    value.replace("720", '"PRIVATE"'),
  ]) {
    const refused = run(bad, "--share");
    assert.equal(refused.status, 2);
    assert.equal(refused.stdout, "");
    assert.doesNotMatch(refused.stderr, /PRIVATE/);
  }
  assert.equal(run(value, "--json", "--share").status, 2);
});

test("a mixed burst can expire without filling its overall result deadline", () => {
  const s = small();
  s.peak = {
    runs: 6,
    deadlineSeconds: 5400,
    spacingSeconds: 86400,
    workSeconds: 600,
  };
  s.attempt = {
    timeoutSeconds: 900,
    maxAttempts: 2,
    successSeconds: 750,
    failedSeconds: 430,
    failuresBeforeRecovery: 1,
  };
  s.month = { days: 30, firstTry: 5, recovered: 1, exhausted: 0 };
  s.comparison.avoidableMonthlyCents = 1200;
  let r = assess(s);
  assert.equal(r.peak.stageForFirstTrySuccess, 0);
  assert.deepEqual(r.peak.lastInitialStart, {
    earliestSeconds: 3430,
    latestSeconds: 3750,
  });
  assert.equal(r.decision, "Resolve the open checks");
  assert.equal(r.review.length, 1);
  assert.match(r.review[0], /queue expiry/);
  s.attempt.failedSeconds = 800;
  r = assess(s);
  assert.deepEqual(r.peak.lastInitialStart, {
    earliestSeconds: 3750,
    latestSeconds: 3800,
  });
  assert.equal(r.decision, "Resolve the open checks");
  s.attempt.failedSeconds = 430;
  s.attempt.successSeconds = 719.9;
  assert.equal(assess(s).decision, "Consider a controlled comparison");
  s.attempt.successSeconds = 720;
  assert.equal(assess(s).decision, "Resolve the open checks");
});

test("one fast failure can free a slot before the successful-work estimate", () => {
  const s = structuredClone(example);
  const r = assess(s);
  assert.equal(r.peak.stageForFirstTrySuccess, 1);
  assert.deepEqual(r.peak.lastInitialStart, {
    earliestSeconds: 2150,
    latestSeconds: 3750,
  });
  s.peak.runs = limits.projectUnfinished + 1;
  assert.equal(assess(s).peak.lastInitialStart, null);
});
