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
  // Both recoveries could fall outside the peak, or together inside it.
  r = assess(s);
  assert.deepEqual(r.blocked, []);
  assert.equal(r.review.length, 1);
  assert.match(r.review[0], /slower runs/);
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

test("check raw success timing separately from rounded charges and failures", () => {
  const s = small();
  s.peak.workSeconds = 3000;
  s.peak.deadlineSeconds = s.peak.spacingSeconds = 9600;
  s.comparison.avoidableMonthlyCents = 100;
  s.attempt.timeoutSeconds = 3600;
  s.attempt.successSeconds = 3719.1;
  const possible = assess(s);
  assert.equal(possible.decision, "Consider a controlled comparison");
  assert.equal(possible.bill.monthlyMicroUsd, 372000);
  s.attempt.successSeconds = 3720;
  const rounded = assess(s);
  assert.equal(rounded.decision, "Resolve the open checks");
  assert.deepEqual(rounded.bill, { ...possible.bill, cashDeltaMicroUsd: null });
  assert.match(rounded.review.join(" "), /launch-to-stop/);

  s.attempt = { timeoutSeconds: 3600, maxAttempts: 2 };
  const recovery = { runs: 1, failedSeconds: [30], successSeconds: 8000 };
  s.month = { days: 30, groups: [recovery] };
  const grouped = assess(s);
  assert.equal(grouped.decision, "Resolve the open checks");
  assert.equal(grouped.bill.monthlyMicroUsd, 732000);
  assert.equal(grouped.bill.cashDeltaMicroUsd, null);
  assert.deepEqual(grouped.review, rounded.review);
  recovery.successSeconds = 3700;
  assert.equal(assess(s).decision, "Consider a controlled comparison");
  s.month.groups.push({
    runs: 1,
    failedSeconds: [3800],
    successSeconds: null,
    stoppedEarly: true,
  });
  assert.doesNotMatch(assess(s).review.join(" "), /launch-to-stop/);
});

test("review a retry after a possible timeout while preserving the bill", () => {
  const s = small();
  s.month = { days: 30, firstTry: 0, recovered: 1, exhausted: 0 };
  s.comparison.avoidableMonthlyCents = 100;
  s.attempt.failedSeconds = 719.9;
  const before = assess(s);
  assert.equal(before.decision, "Consider a controlled comparison");
  assert.equal(before.capacityVerified, false);
  assert.ok(before.bill.cashDeltaMicroUsd < 0);
  s.attempt.failedSeconds = 720;
  const atLimit = assess(s);
  assert.equal(atLimit.decision, "Resolve the open checks");
  assert.equal(atLimit.bill.monthlyMicroUsd, before.bill.monthlyMicroUsd);
  assert.equal(atLimit.bill.cashDeltaMicroUsd, null);
  assert.match(atLimit.review.join(" "), /timeout ends the run/);

  const group = { runs: 1, failedSeconds: [720], successSeconds: 5 };
  s.attempt = { timeoutSeconds: 600, maxAttempts: 2 };
  s.month = { days: 30, groups: [group] };
  assert.deepEqual(assess(s), atLimit);
  group.successSeconds = null;
  group.failedSeconds = [5, 721];
  assert.doesNotMatch(assess(s).review.join(" "), /timeout ends the run/);
  group.failedSeconds.reverse();
  assert.match(assess(s).review.join(" "), /timeout ends the run/);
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
    assess(s).blocked.some((reason) => reason.includes("no remaining problem")),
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

// A burst with no open checks unless its first launches reach queue expiry.
function burst(runs, workSeconds, groups) {
  const s = small();
  s.peak = { runs, workSeconds, deadlineSeconds: 8000, spacingSeconds: 9000 };
  s.attempt = { timeoutSeconds: 1800, maxAttempts: 2 };
  s.month = { days: 30, groups };
  s.comparison.avoidableMonthlyCents = 100;
  return s;
}

function checkQueue(profile, latestSeconds, expires) {
  const r = assess(profile);
  assert.equal(r.peak.stageForFirstTrySuccess, 0);
  assert.equal(r.peak.lastInitialStart.latestSeconds, latestSeconds);
  assert.deepEqual(r.blocked, []);
  assert.equal(r.review.length, expires ? 1 : 0);
  if (expires) assert.match(r.review[0], /queue expiry/);
}

test("decimal first launches that reach queue expiry are too late", () => {
  // In binary, 1200.3 + 1200.1 + 1199.6 is 3599.9999999999995.
  for (const [third, latest, expires] of [
    [1199.6, 3600, true],
    [1199.5, 3599.9, false],
    [1199.7, 3600.1, true],
    [1199.599999999999, 3599.999999999999, false],
    [1199.600000000001, 3600.000000000001, true],
  ]) {
    const groups = [1200.3, 1200.1, third, 1000].map((successSeconds) => ({
      runs: 1,
      failedSeconds: [],
      successSeconds,
    }));
    checkQueue(burst(4, 800, groups), latest, expires);
    // The input order of the groups must not matter.
    checkQueue(burst(4, 800, groups.toReversed()), latest, expires);
  }
});

test("grouped counts and failed first launches use the same exact boundary", () => {
  // Doubling is exact in binary, so these pairs repeat the shortfall above.
  // Only the first launch of a recovered run delays the next initial start.
  for (const [third, latest, expires] of [
    [599.8, 3600, true],
    [599.75, 3599.9, false],
    [599.85, 3600.1, true],
  ]) {
    const groups = [
      { runs: 2, failedSeconds: [], successSeconds: 600.15 },
      { runs: 2, failedSeconds: [600.05], successSeconds: 500 },
      { runs: 2, failedSeconds: [], successSeconds: third },
      { runs: 1, failedSeconds: [], successSeconds: 500 },
    ];
    checkQueue(burst(7, 500, groups), latest, expires);
  }
});

test("durations in scientific notation count toward queue expiry", () => {
  for (const [tiny, latest, expires] of [
    [1e-7, 3600, true],
    [9e-8, 3599.99999999, false],
    [1.1e-7, 3600.00000001, true],
    // Still early, though the reported number has to round to 3600.
    [9.99999999999999e-8, 3600, false],
  ]) {
    const groups = [
      { runs: 1, failedSeconds: [], successSeconds: 1200.3 },
      { runs: 1, failedSeconds: [], successSeconds: 1200.1 },
      { runs: 1, failedSeconds: [], successSeconds: 1199.5999999 },
      { runs: 1, failedSeconds: [tiny], successSeconds: 1000 },
      { runs: 1, failedSeconds: [0], successSeconds: 1000 },
    ];
    checkQueue(burst(5, 800, groups), latest, expires);
  }
});

test("repeated decimal durations fill peak and monthly time exactly", () => {
  // In binary, 100 * 4.35 is 434.99999999999994. The same shortfall appears
  // when each run spends 0.35 seconds failing and four seconds succeeding.
  for (const [firstTry, recovered, successSeconds] of [
    [100, 0, 4.35],
    [0, 100, 4],
  ]) {
    const s = small();
    s.month = { days: 30, firstTry, recovered, exhausted: 0 };
    Object.assign(s.attempt, { successSeconds, failedSeconds: 0.35 });
    for (const [deadlineSeconds, spacingSeconds, late, repeats] of [
      [435, 9000, true, false],
      [436, 9000, false, false],
      [9000, 435, false, true],
      [9000, 436, false, false],
    ]) {
      s.peak = { runs: 100, workSeconds: 4, deadlineSeconds, spacingSeconds };
      const r = assess(s);
      const review = r.review.join(" ");
      assert.deepEqual(r.blocked, []);
      assert.equal(review.includes("exceeds the peak deadline"), late);
      assert.equal(review.includes("exceeds the interval"), repeats);
    }
  }

  // One million runs stay one row. Thirty days hold 2,592,000 seconds.
  const s = small();
  s.peak.workSeconds = 2;
  s.month.firstTry = 1_000_000;
  for (const [seconds, full] of [
    [2.592, true],
    [2.591999, false],
    [2.592001, true],
  ]) {
    s.attempt.successSeconds = seconds;
    const r = assess(s);
    assert.deepEqual(r.blocked, []);
    assert.equal(r.review.join(" ").includes("monthly capacity"), full);
  }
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

test("share distinguishes reported repair timing from the original problem", () => {
  const s = small();
  s.checks.problemAfterRepair = false;
  for (const [time, expected] of [
    [null, /timing is unknown/],
    [s.peak.deadlineSeconds, /met the deadline/],
    [s.peak.deadlineSeconds + 1, /missed the deadline/],
  ]) {
    s.comparison.repairedPeakSeconds = time;
    const shared = run(JSON.stringify(s), "--share");
    assert.equal(shared.status, 0);
    assert.match(shared.stdout, /Keep the current path/);
    assert.match(shared.stdout, /profile reports no remaining problem/i);
    assert.match(shared.stdout, expected);
    assert.equal(
      shared.stdout.includes("despite the reported fix"),
      time !== null && time > s.peak.deadlineSeconds,
    );
    assert.doesNotMatch(shared.stdout, /[0-9]|USD|\.json/);
  }
});

test("share distinguishes a partial result set from no results", () => {
  const s = small();
  s.month.exhausted = 1;
  for (const [firstTry, recovered, expected] of [
    [1, 0, /Some modeled runs/],
    [0, 1, /Some modeled runs/],
    [0, 0, /No modeled run/],
  ]) {
    s.month.firstTry = firstTry;
    s.month.recovered = recovered;
    const shared = run(JSON.stringify(s), "--share");
    assert.equal(shared.status, 0);
    assert.match(shared.stdout, /Resolve the open checks/);
    assert.match(shared.stdout, expected);
    assert.doesNotMatch(shared.stdout, /[0-9]|USD|\.json/);
  }
});

test("equal mean failure times can reverse the monthly cash comparison", () => {
  const profile = JSON.parse(
    readFileSync(new URL("./grouped.json", import.meta.url)),
  );
  const report = assess(profile);
  assert.equal(report.bill.successfulRuns, 12_000);
  assert.equal(report.bill.failedLaunches, 2_400);
  assert.equal(report.bill.monthlyMicroUsd, 93_000_000);
  assert.equal(report.bill.cashDeltaMicroUsd, 3_000_000);
  assert.equal(report.decision, "Resolve the open checks");
  const shared = run(JSON.stringify(profile), "--share");
  assert.equal(shared.status, 0);
  assert.match(shared.stdout, /higher monthly cost/);
  assert.doesNotMatch(shared.stdout, /[0-9]|USD|\.json/);
  profile.month = { days: 30, firstTry: 9600, recovered: 2400, exhausted: 0 };
  Object.assign(profile.attempt, {
    successSeconds: 30,
    failedSeconds: 60,
    failuresBeforeRecovery: 1,
  });
  assert.equal(assess(profile).bill.cashDeltaMicroUsd, -3_600_000);
});

test("grouped runs preserve attempt order, caps, raw timing and missing results", () => {
  const s = small();
  s.attempt = { timeoutSeconds: 20, maxAttempts: 3 };
  s.month = {
    days: 30,
    groups: [
      { runs: 1, failedSeconds: [], successSeconds: 5.5 },
      { runs: 2, failedSeconds: [7], successSeconds: 12 },
      { runs: 1, failedSeconds: [61.01, 130], successSeconds: 22 },
    ],
  };
  s.peak.runs = 2;
  s.peak.deadlineSeconds = 200;
  s.comparison.avoidableMonthlyCents = 100;
  const { bill, peak, review } = assess(s);
  assert.deepEqual(peak.lastInitialStart, {
    earliestSeconds: 5.5,
    latestSeconds: 61.01,
  });
  assert.equal(bill.monthlyMicroUsd, (60 + 2 * 120 + 240) * 100);
  assert.equal(bill.failedLaunchMicroUsd, (2 * 60 + 62 + 130) * 100);
  assert.equal(bill.cashDeltaMicroUsd, -946000);
  assert.match(review.join(" "), /slower runs/);
  const bad = { runs: 1, failedSeconds: [6, 10, 9], successSeconds: null };
  s.month.groups.push(bad);
  const exhausted = assess(s).bill;
  assert.equal(exhausted.exhaustedRuns, 1);
  assert.equal(exhausted.cashDeltaMicroUsd, null);
  assert.equal(exhausted.monthlyMicroUsd, bill.monthlyMicroUsd + 18000);
  for (const patch of [
    { runs: 0 },
    { runs: 1.5 },
    { successSeconds: 10 },
    { failedSeconds: [1] },
    { failedSeconds: [0, 2, null] },
    { failedSeconds: [-1, 2, 3] },
    { owner: "must-not-print" },
  ]) {
    s.month.groups[3] = { ...bad, ...patch };
    assert.throws(() => assess(s));
  }
  const invalid = run(JSON.stringify(s), "--share");
  assert.equal(invalid.status, 2);
  assert.doesNotMatch(invalid.stdout + invalid.stderr, /must-not-print/);
});

test("charge confirmed early stops once and withhold an incomplete comparison", () => {
  const input = JSON.parse(
    readFileSync(new URL("./grouped.json", import.meta.url)),
  );
  input.comparison.avoidableMonthlyCents = 7400;
  input.month.groups = [{ runs: 12000, failedSeconds: [], successSeconds: 30 }];
  assert.equal(assess(input).bill.cashDeltaMicroUsd, -2000000);
  const stopped = {
    runs: 360,
    failedSeconds: [120],
    successSeconds: null,
    stoppedEarly: true,
  };
  input.month.groups.push(stopped);
  const { bill, decision } = assess(input);
  assert.equal(bill.monthlyMicroUsd, 76_320_000);
  assert.equal(bill.failedLaunchMicroUsd, 4_320_000);
  assert.equal(bill.failedLaunches, 360);
  assert.equal(bill.successfulRuns, 12000);
  assert.equal(bill.exhaustedRuns, 0);
  assert.equal(bill.stoppedEarlyRuns, 360);
  assert.equal(bill.cashDeltaMicroUsd, null);
  assert.equal(decision, "Resolve the open checks");
  const full = run(JSON.stringify(input));
  assert.equal(full.status, 0);
  assert.match(full.stdout, /360 stopped early/);
  assert.match(full.stdout, /76\.3200 USD/);
  assert.match(full.stdout, /no like-for-like comparison/);
  const shared = run(JSON.stringify(input), "--share");
  assert.equal(shared.status, 0);
  assert.match(shared.stdout, /Some modeled runs/);
  assert.doesNotMatch(shared.stdout, /[0-9]|USD|\.json/);
});

test("distinguish confirmed early stops from missing, malformed and exhausted attempts", () => {
  const input = small();
  input.attempt = { timeoutSeconds: 20, maxAttempts: 3 };
  const stopped = {
    runs: 2,
    failedSeconds: [0, 200.1],
    successSeconds: null,
    stoppedEarly: true,
  };
  const exhausted = { runs: 1, failedSeconds: [3, 4, 5], successSeconds: null };
  input.month = { days: 30, groups: [stopped, exhausted] };
  const report = assess(input);
  assert.equal(report.bill.monthlyMicroUsd, (2 * 240 + 180) * 100);
  assert.equal(report.bill.cashDeltaMicroUsd, null);
  assert.equal(report.bill.exhaustedRuns, 1);
  assert.equal(report.bill.stoppedEarlyRuns, 2);
  assert.match(report.review.join(" "), /No modeled run/);
  for (const alternate of [
    { stoppedEarly: false },
    { stoppedEarly: "true" },
    { stoppedEarly: null },
    { successSeconds: 10 },
    { failedSeconds: [] },
    { failedSeconds: [5, 5, 5] },
    { failedSeconds: [0, -1] },
    { stoppedEarly: true, source: "private" },
  ]) {
    input.month.groups[0] = { ...stopped, ...alternate };
    assert.throws(() => assess(input));
  }
  delete stopped.stoppedEarly;
  input.month.groups[0] = stopped;
  assert.throws(() => assess(input), /exhausted/);
});

test("the same recoveries give the same peak warning in both formats", () => {
  const fixed = small();
  fixed.peak = { ...example.peak, runs: 4 };
  fixed.attempt = { ...example.attempt };
  fixed.month = { days: 30, firstTry: 116, recovered: 4, exhausted: 0 };
  fixed.comparison = {
    repairedPeakSeconds: 5400,
    avoidableMonthlyCents: 1200,
    extraMonthlyCents: 150,
  };
  const grouped = {
    ...structuredClone(fixed),
    attempt: { timeoutSeconds: 900, maxAttempts: 2 },
    month: {
      days: 30,
      groups: [
        { runs: 116, failedSeconds: [], successSeconds: 750 },
        { runs: 4, failedSeconds: [430], successSeconds: 750 },
      ],
    },
  };
  for (const [deadline, spacing] of [
    [3600, 86400],
    [4720, 86400],
    [4800, 4720],
    [4800, 86400],
  ]) {
    for (const profile of [fixed, grouped]) {
      profile.peak.deadlineSeconds = deadline;
      profile.peak.spacingSeconds = spacing;
    }
    const result = assess(fixed);
    assert.deepEqual(result, assess(grouped));
    assert.equal(result.bill.cashDeltaMicroUsd, -1328000);
    if (Math.min(deadline, spacing) <= 4720) {
      assert.equal(result.decision, "Resolve the open checks");
      assert.match(result.review.join(" "), /slower runs/);
    } else assert.equal(result.decision, "Consider a controlled comparison");
  }
});
