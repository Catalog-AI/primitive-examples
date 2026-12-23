// Snapshot for one managed project. Keep separate from the local runner defaults.
const MiB = 1024 * 1024;
export const limits = Object.freeze({
  asOf: "2026-12-21",
  projectSlots: 1,
  sharedSlots: 2,
  projectUnfinished: 10,
  workspaceUnfinished: 20,
  sharedUnfinished: 100,
  queueSeconds: 3600,
  provisioningSeconds: 120,
  timeoutSeconds: 3600,
  maxAttempts: 3,
  microUsdPerSecond: 100,
  minimumSeconds: 60,
  holdOverheadSeconds: 60,
  inputBytes: 262144,
  resultBytes: 65536,
  bundleBytes: 10 * MiB,
  deploymentRequestBytes: 11 * MiB,
  filesPerRun: 16,
  fileBytesPerRun: 50 * MiB,
  deployedBytes: 256 * MiB,
  storedBytes: 1024 * MiB,
  dailyDownloadBytes: 256 * MiB,
});

const checks = {
  recurring: "One-off work lacks a recurring case.",
  selfContained: "The calculation depends on unsupported runtime features.",
  dataApproved: "The data or processing location is unsuitable.",
  problemAfterRepair: "The profile reports no remaining problem after repair.",
  outputMatched: "The results differ.",
  recoveryPassed: "Recovery or result delivery failed.",
  rollbackPassed: "Rollback failed.",
};

const pending = {
  recurring: "Confirm how often this job runs.",
  selfContained: "Check runtime and data dependencies.",
  dataApproved: "Confirm approval for this data and processing location.",
  problemAfterRepair: "Identify the problem that remains after a fair repair.",
  outputMatched: "Compare results against the independent reference.",
  recoveryPassed: "Prove recovery and delivery to the right owner.",
  rollbackPassed: "Rehearse rollback.",
};
const resources = {
  inputBytes: "Compact JSON input",
  resultBytes: "Compact JSON result",
  bundleBytes: "Bundle size",
  deploymentRequestBytes: "Deployment request size",
  filesPerRun: "File count across attempts",
  fileBytesPerRun: "File bytes across attempts",
  deployedBytes: "Workspace deployments",
  storedBytes: "Workspace storage",
  dailyDownloadBytes: "Daily workspace downloads",
};

// Require a complete profile. No free text, identifiers or arbitrary paths.
// Numeric bounds also keep aggregate microdollars within safe integer range.
const positive = [1, 1_000_000_000];
const count = [0, 1_000_000];
const bytes = [0, 1_000_000_000_000];
const optional = ([min, max]) => [min, max, true];
const fields = {
  peak: {
    runs: [1, 1_000_000],
    deadlineSeconds: positive,
    spacingSeconds: positive,
    workSeconds: positive,
  },
  attempt: {
    timeoutSeconds: [1, limits.timeoutSeconds],
    maxAttempts: [1, limits.maxAttempts],
    successSeconds: "elapsed",
    failedSeconds: "elapsed",
    failuresBeforeRecovery: [0, limits.maxAttempts - 1],
  },
  month: {
    days: [28, 31],
    firstTry: count,
    recovered: count,
    exhausted: count,
  },
  size: {
    inputBytes: positive,
    resultBytes: positive,
    bundleBytes: positive,
    deploymentRequestBytes: positive,
    filesPerRun: count,
    fileBytesPerRun: bytes,
  },
  workspace: {
    deployedBytes: optional(bytes),
    storedBytes: optional(bytes),
    dailyDownloadBytes: optional(bytes),
  },
  comparison: {
    repairedPeakSeconds: optional(positive),
    avoidableMonthlyCents: optional([0, 1_000_000_000]),
    extraMonthlyCents: optional([0, 1_000_000_000]),
  },
  checks: Object.fromEntries(Object.keys(checks).map((key) => [key, "check"])),
};

function shape(value, expected) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== Object.keys(expected).length ||
    Object.keys(expected).some((key) => !Object.hasOwn(value, key))
  ) {
    throw Error("Use exactly the fields in example.json or grouped.json.");
  }
}

function validate(profile) {
  shape(profile, fields);
  const grouped = Array.isArray(profile.month?.groups);
  const expected = grouped
    ? {
        ...fields,
        attempt: {
          timeoutSeconds: fields.attempt.timeoutSeconds,
          maxAttempts: fields.attempt.maxAttempts,
        },
        month: { days: fields.month.days, groups: "groups" },
      }
    : fields;
  for (const [group, schema] of Object.entries(expected)) {
    shape(profile[group], schema);
    for (const [key, rule] of Object.entries(schema)) {
      const value = profile[group][key];
      if (rule === "groups") continue;
      if (rule === "check") {
        if (![true, false, null].includes(value))
          throw Error(`Use true, false or null for checks.${key}.`);
      } else if (rule === "elapsed") {
        if (!elapsed(value)) {
          throw Error(`Use elapsed seconds for ${group}.${key}.`);
        }
      } else {
        const [min, max, nullable] = rule;
        if (value === null && nullable) continue;
        if (!Number.isSafeInteger(value) || value < min || value > max) {
          throw Error(
            `Use a whole number from ${min} to ${max} for ${group}.${key}.`,
          );
        }
      }
    }
  }
  const { peak, month, attempt, size, workspace } = profile;
  const groups = outcomes(month, attempt, peak.workSeconds);
  const runCount = groups.reduce((sum, g) => sum + g.runs, 0);
  if (runCount > 3 * count[1])
    throw Error("Too many runs in the monthly profile.");
  if (peak.runs > runCount) throw Error("Peak runs exceed monthly runs.");
  if (!grouped && attempt.successSeconds < peak.workSeconds)
    throw Error("Success time must include the calculation.");
  if (
    !grouped &&
    month.recovered &&
    (!attempt.failuresBeforeRecovery ||
      attempt.failuresBeforeRecovery >= attempt.maxAttempts)
  ) {
    throw Error(
      "Recovered runs need failures and a remaining attempt for success.",
    );
  }
  if (size.deploymentRequestBytes < size.bundleBytes)
    throw Error("Deployment request must include the bundle.");
  if (
    workspace.deployedBytes !== null &&
    workspace.deployedBytes < size.bundleBytes
  )
    throw Error("Workspace deployments must include this bundle.");
  if (
    workspace.storedBytes !== null &&
    workspace.storedBytes < size.fileBytesPerRun
  )
    throw Error("Workspace storage must include this run.");
  if (!size.filesPerRun && size.fileBytesPerRun)
    throw Error("Files are missing for the specified file bytes.");
  return groups;
}

// Keep all the launches of a run together. Both profile formats feed the same
// meter. Never expand a run count into copies of a job.
function outcomes(month, attempt, workSeconds) {
  if (!month.groups) {
    return [
      {
        runs: month.firstTry,
        failedSeconds: [],
        successSeconds: attempt.successSeconds,
      },
      {
        runs: month.recovered,
        failedSeconds: Array(attempt.failuresBeforeRecovery).fill(
          attempt.failedSeconds,
        ),
        successSeconds: attempt.successSeconds,
      },
      {
        runs: month.exhausted,
        failedSeconds: Array(attempt.maxAttempts).fill(attempt.failedSeconds),
        successSeconds: null,
      },
    ].filter((g) => g.runs > 0);
  }
  if (!month.groups.length || month.groups.length > 200)
    throw Error("Use one to two hundred monthly groups.");
  for (const row of month.groups) {
    const keys = { runs: count, failedSeconds: [], successSeconds: null };
    const stoppedEarly = row?.stoppedEarly === true;
    shape(row, stoppedEarly ? { ...keys, stoppedEarly } : keys);
    const { runs, failedSeconds: failed, successSeconds: success } = row;
    if (!Number.isSafeInteger(runs) || runs < 1 || runs > count[1])
      throw Error(
        "Each group needs a positive whole run count up to one million.",
      );
    if (
      !Array.isArray(failed) ||
      failed.length > attempt.maxAttempts ||
      !failed.every(elapsed)
    )
      throw Error(
        "Use a list of elapsed seconds for each run’s failed launches.",
      );
    if (stoppedEarly) {
      if (
        success !== null ||
        !failed.length ||
        failed.length >= attempt.maxAttempts
      )
        throw Error(
          "An early stop needs a failed launch, no success and an unused attempt.",
        );
    } else if (success === null) {
      if (failed.length !== attempt.maxAttempts)
        throw Error("An exhausted run must include every failed launch.");
    } else if (
      !elapsed(success) ||
      success < workSeconds ||
      failed.length >= attempt.maxAttempts
    ) {
      throw Error(
        "Allow a remaining attempt and enough time for a successful calculation.",
      );
    }
  }
  return month.groups;
}

function elapsed(seconds) {
  return Number.isFinite(seconds) && seconds >= 0 && seconds <= 1_000_000_000;
}

// Round each billable launch independently. Cap the entire run in launch
// order before multiplying by the number of runs with that same history.
function charges({ attempt: a, comparison: c, checks }, admitted, groups) {
  const hold = (a.timeoutSeconds + limits.holdOverheadSeconds) * a.maxAttempts;
  const meter = (s) => Math.max(limits.minimumSeconds, Math.ceil(s));
  let failedLaunches = 0,
    successfulRuns = 0,
    exhaustedRuns = 0,
    stoppedEarlyRuns = 0;
  let failedSeconds = 0,
    successSeconds = 0;
  for (const {
    runs,
    failedSeconds: failed,
    successSeconds: success,
    stoppedEarly,
  } of groups) {
    const used = Math.min(
      hold,
      failed.reduce((sum, s) => sum + meter(s), 0),
    );
    failedSeconds += runs * used;
    failedLaunches += runs * failed.length;
    if (stoppedEarly) stoppedEarlyRuns += runs;
    else if (success === null) exhaustedRuns += runs;
    else {
      successfulRuns += runs;
      successSeconds += runs * Math.min(hold - used, meter(success));
    }
  }
  const usd = (seconds) => seconds * limits.microUsdPerSecond;
  const monthly = usd(successSeconds + failedSeconds);
  const comparable =
    checks.outputMatched === true &&
    checks.recoveryPassed === true &&
    c.extraMonthlyCents !== null &&
    c.avoidableMonthlyCents !== null &&
    !exhaustedRuns &&
    !stoppedEarlyRuns;
  return {
    successfulRuns,
    failedLaunches,
    exhaustedRuns,
    stoppedEarlyRuns,
    holdPerRunMicroUsd: usd(hold),
    initialHoldMicroUsd: usd(hold * admitted),
    failedLaunchMicroUsd: usd(failedSeconds),
    monthlyMicroUsd: monthly,
    cashDeltaMicroUsd: comparable
      ? monthly + (c.extraMonthlyCents - c.avoidableMonthlyCents) * 10_000
      : null,
  };
}

// Read a validated duration as the decimal JavaScript prints for it, such as
// 1200.3 or 1e-7. Its value is digits / 10 ** places, with no binary error.
function decimal(seconds) {
  const [mantissa, exponent = "0"] = String(seconds).split("e");
  const [whole, fraction = ""] = mantissa.split(".");
  return {
    digits: BigInt(whole + fraction),
    places: fraction.length - Number(exponent),
  };
}

// Binary sums of decimal durations can land just below a limit they reach.
// Count whole ticks of the finest decimal place in the profile instead.
// Durations are raw elapsed time, independent of billing.
function exactClock(groups) {
  const launches = groups.map((g) =>
    [...g.failedSeconds, g.successSeconds ?? 0].map(decimal),
  );
  const places = Math.max(...launches.flat().map((d) => d.places));
  const rows = groups.map(({ runs }, i) => {
    const ticks = launches[i].map(
      (d) => d.digits * 10n ** BigInt(places - d.places),
    );
    return {
      runs,
      first: ticks[0],
      total: ticks.reduce((sum, t) => sum + t, 0n),
    };
  });
  return {
    rows,
    ticks: (wholeSeconds) => BigInt(wholeSeconds) * 10n ** BigInt(places),
    // For the report only. Compare ticks, since this rounds to a number.
    seconds: (ticks) => Number(`${ticks}e-${places}`),
  };
}

// Compute the ends of the possible range without assuming how the jobs
// were ordered. Multiply by each run count instead of expanding it.
function occupied(rows, runs, key, longestFirst = false) {
  const sorted = [...rows].sort((a, b) =>
    a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0,
  );
  if (longestFirst) sorted.reverse();
  let ticks = 0n;
  for (const row of sorted) {
    const take = Math.min(runs, row.runs);
    ticks += BigInt(take) * row[key];
    runs -= take;
    if (!runs) break;
  }
  return ticks;
}

export function assess(profile) {
  const groups = validate(profile);
  const { peak: p, attempt, workspace, size, month, comparison } = profile;
  const work = p.runs * p.workSeconds;

  const perSlot = Math.floor(p.deadlineSeconds / p.workSeconds);
  const slots = perSlot ? Math.ceil(p.runs / perSlot) : null;
  const best = Math.ceil(p.runs / limits.projectSlots) * p.workSeconds;
  const admitted = Math.min(p.runs, limits.projectUnfinished);
  const bill = charges(profile, admitted, groups);
  const monthlyWork = bill.successfulRuns * p.workSeconds;
  // Starts must precede queue expiry. At exactly one hour the next start is too late.
  const starts = Math.min(
    admitted,
    Math.ceil(limits.queueSeconds / p.workSeconds) * limits.projectSlots,
  );
  const clock = exactClock(groups);
  const latestStart = occupied(clock.rows, p.runs - 1, "first", true);
  const lastInitialStart =
    p.runs > limits.projectUnfinished
      ? null
      : {
          earliestSeconds: clock.seconds(
            occupied(clock.rows, p.runs - 1, "first"),
          ),
          latestSeconds: clock.seconds(latestStart),
        };
  const blocked = [],
    review = [];
  for (const [key, reason] of Object.entries(checks)) {
    if (profile.checks[key] === false) blocked.push(reason);
    if (profile.checks[key] === null) review.push(pending[key]);
  }
  for (const [key, value] of Object.entries({ ...size, ...workspace })) {
    if (value !== null && value > limits[key])
      blocked.push(`Over limit · ${resources[key]}`);
  }
  if (Object.values(workspace).includes(null))
    review.push("Check workspace deployment, storage and download quotas.");
  if (p.workSeconds > attempt.timeoutSeconds)
    blocked.push("Calculation exceeds the configured timeout.");
  // Launch can precede exchange. Exchange must happen before provisioning
  // expires and starts the attempt timer. Compare raw time before rounding.
  const attemptLimit = attempt.timeoutSeconds + limits.provisioningSeconds;
  const checkSuccess = groups.some(
    (g) => g.successSeconds !== null && g.successSeconds >= attemptLimit,
  );
  // A final failure can run long while the worker stops. A timeout
  // cannot lead to another attempt in the same run.
  const checkRetry = groups.some((g) =>
    g.failedSeconds.some(
      (seconds, i) =>
        seconds >= attemptLimit &&
        (g.successSeconds !== null || i + 1 < g.failedSeconds.length),
    ),
  );
  if (checkSuccess || checkRetry) bill.cashDeltaMicroUsd = null;
  if (checkSuccess)
    review.push(
      "Check the raw launch-to-stop time and clock alignment. A successful attempt should finish before the provisioning window plus the timeout. The hold caps charges only.",
    );
  if (checkRetry)
    review.push(
      "Check the raw launch-to-stop time and clocks before counting a retry. A timeout ends the run. Record an authorized replay as a separate run.",
    );
  if (best > p.deadlineSeconds)
    blocked.push("Even an empty project misses the deadline.");
  if (monthlyWork > month.days * 86400 * limits.projectSlots)
    blocked.push("Monthly work exceeds project capacity.");
  if (best > p.spacingSeconds)
    blocked.push("Repeating this peak grows the queue.");
  if (best === p.deadlineSeconds || best === p.spacingSeconds)
    review.push("No time remains for launch or recovery.");
  if (p.runs > starts)
    review.push(
      "Stage submissions for a burst of first-try successes to avoid overflow or expiry.",
    );
  else if (latestStart >= clock.ticks(limits.queueSeconds))
    review.push(
      "Stage submissions. The modeled order of first launches can cause queue expiry.",
    );
  const missingResults = bill.exhaustedRuns + bill.stoppedEarlyRuns;
  if (missingResults)
    review.push(
      bill.successfulRuns
        ? "Some modeled runs ended without success. Account for missing results before comparing costs."
        : "No modeled run produces a result. Investigate failures before comparing costs.",
    );
  if (comparison.repairedPeakSeconds === null)
    review.push(
      "Repaired peak timing is unknown. Measure the worker on the same peak.",
    );
  else if (
    comparison.repairedPeakSeconds > p.deadlineSeconds &&
    profile.checks.problemAfterRepair === false
  )
    review.push(
      "The repair missed the deadline despite the reported fix. Check the target and the measured workload before deciding.",
    );
  if (
    comparison.avoidableMonthlyCents === null ||
    comparison.extraMonthlyCents === null
  )
    review.push("Cash comparison incomplete.");

  // Elapsed estimates can flag a bad plan, but are not hard computation bounds.
  // Count occupied time without billing minimums, rounding or reservation caps.
  if (!blocked.length) {
    const monthBusy = clock.rows.reduce(
      (sum, row) => sum + BigInt(row.runs) * row.total,
      0n,
    );
    if (monthBusy >= clock.ticks(month.days * 86400 * limits.projectSlots))
      review.push(
        "Modeled launch time leaves no monthly capacity for scheduling or other work.",
      );
    if (p.workSeconds === attempt.timeoutSeconds)
      review.push(
        "The calculation leaves no time inside the attempt timeout for setup or reporting.",
      );
    if (!missingResults) {
      // Shortest observed runs first. A burst containing longer runs may do worse.
      const peakBusy = occupied(clock.rows, p.runs, "total");
      const slowestBusy = occupied(clock.rows, p.runs, "total", true);
      const deadline = clock.ticks(p.deadlineSeconds * limits.projectSlots);
      const spacing = clock.ticks(p.spacingSeconds * limits.projectSlots);
      const budget = deadline < spacing ? deadline : spacing;
      if (peakBusy < budget && slowestBusy >= budget)
        review.push(
          "Test a peak with the slower runs. They could consume the deadline or the time between peaks.",
        );
      if (best < p.deadlineSeconds && peakBusy >= deadline)
        review.push("Modeled launch time fills or exceeds the peak deadline.");
      if (best < p.spacingSeconds && peakBusy >= spacing)
        review.push(
          "Modeled launch time fills or exceeds the interval between peaks.",
        );
    }
  }
  if (bill.cashDeltaMicroUsd !== null && bill.cashDeltaMicroUsd > 0)
    review.push(
      "Decide whether the remaining problem merits a higher monthly cost.",
    );
  const decision = blocked.length
    ? "Keep the current path"
    : review.length
      ? "Resolve the open checks"
      : "Consider a controlled comparison";
  return {
    decision,
    capacityVerified: false,
    blocked,
    review,
    limits,
    peak: {
      bestSeconds: best,
      deadlineSeconds: p.deadlineSeconds,
      minimumSlots: slots,
      minimumSteadySlots: Math.ceil(work / p.spacingSeconds),
      unfinishedLimitOverflow: p.runs - admitted,
      stageForFirstTrySuccess: p.runs - starts,
      lastInitialStart,
      admitted,
      repairedPeakSeconds: comparison.repairedPeakSeconds,
    },
    minimumMonthlyWorkSeconds: monthlyWork,
    bill,
  };
}
