# Should this job leave your worker?

Compare one recurring calculation on a repaired worker with the estimated cost and limits of one managed Primitive project. Keep your existing queue, database, authorization and final writes. If the repair solves the problem, stop there.

For one burst, the [batch calculator](https://primitivesystems.dev/tools/job-deadline) compares full-speed slots. Use this worksheet when retries, missing results, monthly costs or rollback could change the decision.

## Check the peak before writing code

From the examples checkout, open `worker-pilot/` and use Node 24.20 or later on the 24.x line. All commands here run offline with Node's built-in modules. No package installation, signup or credentials are needed. The links to the website are optional.

```sh
node fit.mjs
node --test fit.test.mjs
node fit.mjs --share
```

The [synthetic example](example.json) models six simultaneous calculations taking at least twelve minutes each. A project can run one attempt at a time. **Even with no startup, queueing or retries, the last result takes at least 72 minutes.** The one-hour deadline needs two slots. The service-wide cap of two gives this project no extra slot.

All six fit under the ten-run project backlog cap in an empty project. If the first five all finish the calculation, the sixth cannot start before the one-hour queue deadline. A failed attempt can free a slot sooner. Keep at least one request in the existing queue and submit in stages. Leave extra slack for launch and retry delays. It cannot fix the missed deadline.

The same synthetic month has 120 runs. Of these, 115 succeed on the first attempt, four recover and one exhausts both attempts. Only 119 produce a result, so a like-for-like cash comparison is withheld. If every modeled attempt launches and is billed, the estimated bill is **$9.1830**, including **$0.2580** for six failed launches. Each accepted run holds **$0.1920** in credit until settlement. Unused credit returns at settlement. The hold is separate from the bill.

## When the answer changes

Take another synthetic month with four jobs per daily burst, 116 first-attempt successes, four recoveries and no exhausted runs. Keep the example's durations. At the published rate the estimate is 120 × 750 successful seconds plus 4 × 430 failed seconds, or **$9.1720** for the month. Suppose moving this calculation adds $1.50 in other costs.

| Evidence | Decision |
| --- | --- |
| The repaired worker meets the deadline and solves the problem | **Keep the current path**, even if another option looks cheaper. |
| The problem remains, but the current host must stay | **Resolve the open checks.** With no avoidable cost, the additional spend is $10.6720 per month. If recovery is unverified, the calculator withholds the cash difference. |
| The problem remains, $12 in monthly costs really disappear and all checks pass | **Consider a controlled comparison.** The modeled difference is −$1.3280 per month. Verify it before changing any routing. |

The figures are hypothetical. The last decision does not establish deployment access, available capacity or approval to spend.

## Try your workload

Keep your profile outside the checkout and replace every assumption in a copy of `example.json`. The example's `true` values apply only to synthetic data. Use only aggregate numbers and booleans. Set unknown checks, workspace totals and comparison inputs to `null`. Never supply records, logs, paths, source, IDs, keys or credentials.

```sh
node fit.mjs --stdin < /path/to/profile.json
node fit.mjs --stdin --json < /path/to/profile.json
node fit.mjs --stdin --share < /path/to/profile.json
```

Keep the input and full report private. `--share` prints a summary to your terminal. It does not publish anything. The share view uses fixed phrases and omits all numbers. Review it before sharing, including what the qualitative reasons reveal. A valid calculation exits zero even when the decision is to stop. Malformed or incomplete profiles exit two.

| Group | Enter |
| --- | --- |
| `peak` | Simultaneous runs in one project, seconds until all results are needed, spacing between repeated bursts and an optimistic whole-second lower bound on calculation work per run. Use a homogeneous job class. |
| `attempt` | Configured timeout and max attempts, estimated launch-to-stop seconds for a success and a failure, and failed launches before each recovered success. Only the two elapsed times accept fractional seconds. |
| `month` | Calendar days and disjoint counts of first-attempt successes, recovered successes and runs exhausting every attempt. Each exhausted run has no successful result. Run separate scenarios for different retry patterns. |
| `size` | Compact UTF-8 JSON bytes for input and return value, bundle bytes and whole encoded deployment request bytes. Include all staged files and bytes across attempts of one run. |
| `workspace` | Projected high points across the entire workspace, including existing deployments, retained and pending files, and downloads on the busiest day. |
| `comparison` | Elapsed seconds for the repaired worker on the same peak. Enter monthly USD cents that would actually disappear and new costs beyond the usage bill. Shared infrastructure that stays in place saves zero. |
| `checks` | Record true, false or unknown for each item in the [evidence checklist](CHECKLIST.md). A failed check keeps the existing path. Passing every check only warrants considering a controlled comparison. |

### Read the numbers

- **Deadline.** Each slot completes at most `floor(deadlineSeconds / workSeconds)` whole jobs by the deadline. Divide the peak count by that capacity and round up. One job longer than the deadline cannot fit at any concurrency.
- **Cadence.** Divide total peak work by the interval between bursts and round up. This estimates the minimum parallelism to avoid accumulating work if that burst recurs indefinitely. The separate monthly check counts only successful computation. Real launch overhead, contention, retries, collection and other traffic add time.
- **Launch timing.** The calculator separately flags estimates that fill the deadline, cadence or monthly project time. It uses raw launch-to-stop seconds without billing minimums or charge ceilings. For the peak it assigns recoveries outside the burst first. Monthly totals cannot locate actual failures or model retry waits. Test the real burst.
- **Admission.** Only the backlog overflow is an unconditional admission limit. The work-only staging estimate assumes first-attempt successes. The credit figure for simultaneous acceptance uses the unfinished cap alone. Stage with additional slack and backpressure.
- **Last initial start.** For a burst within the backlog cap, consider the first launch of each job. A single slot serves the preceding jobs. The range shows how long they could occupy it using the specified launch durations and monthly outcome counts. For example, five successes at 750 seconds put the sixth start at 3,750 seconds. One failure at 430 seconds among the five brings it forward to 3,430 seconds. A retry gets a fresh queue deadline. The range omits retry competition, other traffic and scheduling gaps. A short first attempt can help the next job start while leaving more work to finish.
- **Billing.** Model only confirmed billable launches. Round each launch up to a second with a 60-second floor and multiply by $0.0001. A run holds and caps its total at `(timeoutSeconds + 60) × maxAttempts` billable seconds. Exclude rejected launches and waived platform failures. Entering zero seconds still bills the minimum. Only count an exhausted run here if all attempts launched and were billable. Timeouts and some permanent errors end early. Mixed termination patterns need a separate ledger. Recover a missing receipt with the original key. An explicit replay is a new run. Estimates exclude credits and tax. JSON currency fields use integer microdollars.
- **Comparison.** Monthly cash difference equals estimated usage plus extra operating costs minus avoidable incumbent costs. A positive number means higher spend. The calculator withholds this difference unless outputs match, recovery passes, no runs are exhausted and both cash inputs are known. Track maintenance time and incident impact separately.

### Limits snapshot

Managed usage pricing, December 21, 2026 UTC. Recheck [current limits](https://primitivesystems.dev/limits) and [pricing](https://primitivesystems.dev/pricing) before a decision. Capacity is shared and can be unavailable.

| Resource | Ceiling |
| --- | --- |
| Active attempts | One per project, two across the service |
| Unfinished runs, including active | 10 per project, 20 per workspace, 100 across the service |
| Attempt duration and count | 3,600 seconds each, up to three attempts |
| JSON input and return value | 256 KiB and 64 KiB |
| Bundle and encoded upload | 10 MiB and 11 MiB |
| Staged files | 16 files, 50 MiB total per run |
| Workspace deployments, stored files, downloads | 256 MiB deployed, 1 GiB stored, 256 MiB downloaded per day |

This snapshot uses a one-hour queue-start deadline. Check current deployment eligibility, credit and remaining project budget separately. Paid refills are for US businesses when available. Account access and admission can vary. For one run, use the existing [price estimator](https://primitivesystems.dev/pricing). For repeated writes, use the [retry inspector](https://primitivesystems.dev/tools/retry-inspector).
