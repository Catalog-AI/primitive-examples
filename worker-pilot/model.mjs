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
  problemAfterRepair: "The repaired worker already solves the problem.",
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
    throw Error("Use exactly the fields in example.json.");
  }
}

function validate(profile) {
  shape(profile, fields);
  for (const [group, schema] of Object.entries(fields)) {
    shape(profile[group], schema);
    for (const [key, rule] of Object.entries(schema)) {
      const value = profile[group][key];
      if (rule === "check") {
        if (![true, false, null].includes(value))
          throw Error(`Use true, false or null for checks.${key}.`);
      } else if (rule === "elapsed") {
        if (!Number.isFinite(value) || value < 0 || value > 1_000_000_000) {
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
  if (peak.runs > month.firstTry + month.recovered + month.exhausted)
    throw Error("Peak runs exceed monthly runs.");
  if (attempt.successSeconds < peak.workSeconds)
    throw Error("Success time must include the calculation.");
  if (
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
}

// Round each billable launch independently. Apply the reservation ceiling to
// the entire run before multiplying by the number of runs in that outcome.
function charges({ attempt: a, month: m, comparison: c, checks }, admitted) {
  const hold = (a.timeoutSeconds + limits.holdOverheadSeconds) * a.maxAttempts;
  const success = Math.max(limits.minimumSeconds, Math.ceil(a.successSeconds));
  const failure = Math.max(limits.minimumSeconds, Math.ceil(a.failedSeconds));
  const retries = m.recovered * a.failuresBeforeRecovery;
  const failedLaunches = retries + m.exhausted * a.maxAttempts;
  const successfulRuns = m.firstTry + m.recovered;
  const recoveredFailures = Math.min(hold, failure * a.failuresBeforeRecovery);
  const failedSeconds =
    recoveredFailures * m.recovered +
    Math.min(hold, failure * a.maxAttempts) * m.exhausted;
  const successSeconds =
    Math.min(hold, success) * m.firstTry +
    Math.min(hold - recoveredFailures, success) * m.recovered;
  const usd = (seconds) => seconds * limits.microUsdPerSecond;
  const monthly = usd(successSeconds + failedSeconds);
  const comparable =
    checks.outputMatched === true &&
    checks.recoveryPassed === true &&
    c.extraMonthlyCents !== null &&
    c.avoidableMonthlyCents !== null &&
    !m.exhausted;
  return {
    successfulRuns,
    failedLaunches,
    exhaustedRuns: m.exhausted,
    holdPerRunMicroUsd: usd(hold),
    initialHoldMicroUsd: usd(hold * admitted),
    failedLaunchMicroUsd: usd(failedSeconds),
    monthlyMicroUsd: monthly,
    cashDeltaMicroUsd: comparable
      ? monthly + (c.extraMonthlyCents - c.avoidableMonthlyCents) * 10_000
      : null,
  };
}

// In a single empty project, each of the preceding first launches either
// succeeds or fails. Monthly totals constrain their possible mix, not their
// order. A retry has a new queue deadline. Ignore retry competition here.
function firstStartRange(runs, month, attempt) {
  if (runs > limits.projectUnfinished) return null;
  const ahead = runs - 1;
  const fewestFailures = Math.max(0, ahead - month.firstTry);
  const mostFailures = Math.min(ahead, month.recovered + month.exhausted);
  const elapsed = (failures) =>
    (ahead - failures) * attempt.successSeconds +
    failures * attempt.failedSeconds;
  const a = elapsed(fewestFailures);
  const b = elapsed(mostFailures);
  return { earliestSeconds: Math.min(a, b), latestSeconds: Math.max(a, b) };
}

export function assess(profile) {
  validate(profile);
  const { peak: p, attempt, workspace, size, month, comparison } = profile;
  const work = p.runs * p.workSeconds;
  const monthlyWork = (month.firstTry + month.recovered) * p.workSeconds;
  const perSlot = Math.floor(p.deadlineSeconds / p.workSeconds);
  const slots = perSlot ? Math.ceil(p.runs / perSlot) : null;
  const best = Math.ceil(p.runs / limits.projectSlots) * p.workSeconds;
  const admitted = Math.min(p.runs, limits.projectUnfinished);
  // Starts must precede queue expiry. At exactly one hour the next start is too late.
  const starts = Math.min(
    admitted,
    Math.ceil(limits.queueSeconds / p.workSeconds) * limits.projectSlots,
  );
  const lastInitialStart = firstStartRange(p.runs, month, attempt);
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
  else if (lastInitialStart.latestSeconds >= limits.queueSeconds)
    review.push(
      "Stage submissions. The modeled order of first launches can cause queue expiry.",
    );
  if (month.exhausted)
    review.push(
      "Some runs exhaust all attempts. Compare costs only after accounting for missing results.",
    );
  if (comparison.repairedPeakSeconds === null)
    review.push("Measure the repaired worker on the same peak.");
  if (
    comparison.avoidableMonthlyCents === null ||
    comparison.extraMonthlyCents === null
  )
    review.push("Cash comparison incomplete.");
  const bill = charges(profile, admitted);
  // Elapsed estimates can flag a bad plan, but are not hard computation bounds.
  // Count occupied time without billing minimums, rounding or reservation caps.
  if (!blocked.length) {
    const success = attempt.successSeconds,
      failure = attempt.failedSeconds;
    const monthBusy =
      bill.successfulRuns * success + bill.failedLaunches * failure;
    if (monthBusy >= month.days * 86400 * limits.projectSlots)
      review.push(
        "Modeled launch time leaves no monthly capacity for scheduling or other work.",
      );
    if (p.workSeconds === attempt.timeoutSeconds)
      review.push(
        "The calculation leaves no time inside the attempt timeout for setup or reporting.",
      );
    if (!month.exhausted) {
      // Assign recoveries outside this burst first. Count only those it cannot avoid.
      const failed =
        Math.max(0, p.runs - month.firstTry) * attempt.failuresBeforeRecovery;
      const peakBusy = p.runs * success + failed * failure;
      if (
        best < p.deadlineSeconds &&
        peakBusy >= p.deadlineSeconds * limits.projectSlots
      )
        review.push("Modeled launch time fills or exceeds the peak deadline.");
      if (
        best < p.spacingSeconds &&
        peakBusy >= p.spacingSeconds * limits.projectSlots
      )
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
