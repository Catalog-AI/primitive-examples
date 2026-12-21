// List-price component model. See docs/compare.md for provider links, billing
// boundaries and omissions. No account, package installation or network I/O.
import assert from "node:assert/strict";

export function model({
  runs = 300,
  seconds = 600,
  retries = 30,
  retrySeconds = 20,
  pullSeconds = 0,
  timeoutSeconds = 600,
} = {}) {
  for (const n of [runs, seconds, retries, retrySeconds, pullSeconds, timeoutSeconds])
    assert(Number.isSafeInteger(n) && n >= 0 && n <= 1e6);
  assert(
    runs > 0 &&
      seconds > 0 &&
      seconds <= 3660 &&
      retries <= runs &&
      retrySeconds > 0 &&
      retrySeconds <= 3660,
  );
  // Compare elapsed launch times only within the same bounds as estimate_job.
  assert(timeoutSeconds >= 1 && timeoutSeconds <= 3600, "Use a 1–3600 second timeout.");
  assert(
    seconds <= timeoutSeconds + 60 && (!retries || retrySeconds <= timeoutSeconds + 60),
    "Pass the configured timeoutSeconds. Each modeled launch must fit timeout + 60 seconds.",
  );
  const executing = seconds * runs + retrySeconds * retries;
  const rounded = (extra) =>
    Math.max(60, seconds + extra) * runs +
    Math.max(60, retrySeconds + extra) * retries;
  // One Linux/x86 task per attempt, 1 vCPU and 2 GB in us-east-1.
  const taskSeconds = rounded(pullSeconds);
  const money = (n) => Number(n.toFixed(7));
  return {
    assumptions: { runs, seconds, retries, retrySeconds, pullSeconds, timeoutSeconds },
    attempts: runs + retries,
    executingSeconds: executing,
    primitive: {
      billedSeconds: rounded(0),
      computeUSD: money(rounded(0) * 0.0001),
      holdSecondsPerTwoAttemptRun: (timeoutSeconds + 60) * 2,
      holdUSDPerTwoAttemptRun: money((timeoutSeconds + 60) * 2 * 0.0001),
    },
    fargate: {
      billedSeconds: taskSeconds,
      taskUSD: money(taskSeconds * (0.000011244 + 2 * 0.000001235)),
    },
    trigger: {
      machine: "Medium 1x",
      computeUSD: money(executing * 0.000085),
      withOneInvocationPerRunUSD: money(executing * 0.000085 + runs * 0.000025),
      withSeparateRetryRunsUSD: money(
        executing * 0.000085 + (runs + retries) * 0.000025,
      ),
    },
    inngest: {
      executionsBeforeRetriesForOneStepPerRun: 2 * runs,
      hostComputeIncludedInModel: false,
    },
  };
}
if (import.meta.main) {
  const values = model();
  assert.equal(values.primitive.computeUSD, 18.18);
  assert.equal(values.primitive.holdSecondsPerTwoAttemptRun, 1320);
  assert.equal(values.fargate.taskUSD, 2.4932052);
  assert.equal(values.trigger.computeUSD, 15.351);
  assert.equal(values.inngest.executionsBeforeRetriesForOneStepPerRun, 600);
  console.log(JSON.stringify(values, null, 2));
  console.log(
    "Fargate example including 15 extra seconds per task",
    model({ pullSeconds: 15 }).fargate,
  );
}
