# Should this job leave your worker?

Compare one recurring calculation on a repaired worker with the estimated cost and limits of one managed Primitive project. Keep your existing queue, database, authorization and final writes. If the repair solves the problem, stop there.

For one burst, the [batch calculator](https://primitivesystems.dev/tools/job-deadline) compares full-speed slots. Use this worksheet when retries, missing results, monthly costs or rollback could change the decision.

Have arrival times and durations? [Replay the queue with different worker counts](../docs/how-many-background-workers.md) to see which requests miss their deadline and how long jobs wait.

[Change the deadline in a browser](https://primitivesystemsdev.github.io/examples/) or [build an offline copy](guide/README.md). Then [check the prediction against two real workers](measure-exports.md).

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

## Before you enter timings

**Check whether the worker can skip work.** Run `node reorder/compare.mjs` for a [synthetic inventory search](reorder/README.md). It checks the entire winning policy and shows first and repeated calls with and without the JIT. If you just ran the BullMQ demo, use [its exact first plan](../queue-bridge/RESULTS.md#reproduce-it) instead.

**Measure the calculation in both runtimes.** A warm Node worker can optimize code that a [Primitive worker runs without the JIT](../queue-bridge/RESULTS.md). For a trusted local script, run the same frozen input with `node` and `node --jitless`. Compare outputs and time the first call and repeated calls separately. A local run with the JIT disabled tells you how sensitive the calculation is to that change. Host speed, provisioning and result collection still need separate measurements. Use `comparison.repairedPeakSeconds` for the repaired worker. Keep any estimate of hosted work provisional until you measure it.

**Have only a [CLI status response](../queue-bridge/HOSTED.md#read-the-time-and-charge-for-one-run)?** Use short and long scenarios for `successSeconds` and `failedSeconds`. The response omits the provider stop time. Attempt finish includes settlement work, and billed seconds can reflect rounding, a minimum or a cap. Check actual charges separately. For a deadline, measure until the recipient can use the verified result.

**Count the project slot once.** Suppose four reports each need at least 720 seconds and a different job needs at least 800 seconds. All five arrive together and share a one-hour deadline. Each workload fits on its own. Together they need at least 3,680 seconds on the same project, even before startup or retries. Keep one workload on the current worker or move it outside the burst. The worksheet considers one job class at a time.

## Can two job types share a worker?

Suppose the data for one report arrives at 09:04 and the result is due by 09:10. A second report can start at 09:06 and is due by 09:11. A third can run any time from 09:00 to 09:20. Each needs at least four minutes on the same worker.

The total looks fine at twelve minutes out of twenty. **The first two reports need eight minutes between 09:04 and 09:11.** No priority change can create the missing minute. Keep one report on a different worker, make its input available earlier or renegotiate a deadline.

Run the [synthetic example](staggered.json) from this directory. Expect exit 3 and `worst.excessMs` of 60000.

```sh
node window.mjs < staggered.json
```

For a private comparison, give [the checker](window.mjs) one row per required job. Use a common time origin and whole milliseconds. The tool accepts up to 1,000 rows and 256 KiB of UTF-8 JSON. Use the literal field names once each and plain integers from zero through 2⁴⁰. The report contains timings and counts. Keep it local.

| Field | What to use |
| --- | --- |
| `readyMs` | Earliest possible start once all inputs are available. A delayed worker pickup would make the window look too short. |
| `dueMs` | Latest acceptable finish, after `readyMs`. Use the actual deadline for each result. |
| `workMs` | Positive lower bound on how long that job occupies the target slot. Leave out queue time. A fastest observed run could still be beaten. With estimates, treat this as a scenario. |

- **Exit 3, overloaded.** At least one window needs more work than one slot can do. `worst` shows the largest shortage. `minSlotsLowerBound` can come from a different window. If `rowsLongerThanOwnWindow` is positive, adding identical slots cannot save every indivisible job.
- **Exit 0, inconclusive.** Even a zero shortage can hide an impossible schedule. A job that needs four uninterrupted minutes between 09:00 and 09:06 cannot fit around a second job occupying 09:02 through 09:04. Replay with real startup, retries and other traffic.
- **Exit 2.** Check the input.

Use this alongside the monthly estimate. Only count capacity available to your project. Do not add the global slot allowance or treat a lower bound as promised capacity.

## When the answer changes

Take another synthetic month with four jobs per daily burst, 116 first-attempt successes, four recoveries and no exhausted runs. Keep the example's durations. At the published rate the estimate is 120 × 750 successful seconds plus 4 × 430 failed seconds, or **$9.1720** for the month. Suppose moving this calculation adds $1.50 in other costs.

The one-hour deadline still needs a check. Four first-try successes take 3,000 seconds. Two recoveries in that burst add 860 seconds, bringing it to **3,860 seconds** before any retry waits. The monthly counts cannot tell you when those failures happened. Replay the burst before relying on the savings.

For the decisions below, suppose the deadline is 80 minutes (4,800 seconds). Even if all four jobs need a retry, the modeled launches take 4,720 seconds. That leaves only 80 seconds for scheduling and retry waits.

| Evidence | Decision |
| --- | --- |
| The repaired worker meets the deadline and solves the problem | **Keep the current path**, even if another option looks cheaper. |
| The problem remains, but the current host must stay | **Resolve the open checks.** With no avoidable cost, the additional spend is $10.6720 per month. If recovery is unverified, the calculator withholds the cash difference. |
| The problem remains, $12 in monthly costs really disappear and all checks pass | **Consider a controlled comparison.** The modeled difference is −$1.3280 per month. Verify it before changing any routing. |

The figures are hypothetical. The offline report always sets `capacityVerified` to `false`. Check shared capacity for your peak and daily volume before changing routing. Credit alone cannot guarantee admission.

### Would a scheduled command remove the same bill?

Suppose a dedicated worker costs $25 a month for one daily report. A scheduled command on your current host can run the whole report for $1 a month. Running only the scheduler there would also cost $1. Both options retire the worker.

With a 1,800-second timeout and 30 successful launches of 1,200 billable seconds each, Primitive usage would be $3.60. Moving the calculation would save $20.40 against today's $25 bill, **but cost $3.60 more than the scheduled repair**. Enter zero for both `avoidableMonthlyCents` and `extraMonthlyCents` because the same $1 stays. If the command meets the deadline and recovers missed reports, set `problemAfterRepair` to `false` and keep it.

### Can a two-minute schedule meet an eight-minute deadline?

**One command can finish in time while a separate submit and collect loop misses the deadline.** Compare the time from the source becoming ready to the owner being able to open the complete report. Include promised dates that never generated a request.

Suppose two approved dates become ready together. Process them serially. Allow five seconds to dispatch each calculation, 90 seconds until its result is readable and 15 seconds to verify and save it. The deadline is 480 seconds after the source becomes ready. Compare two designs.

- A scheduled command starts on the first available callback and does all the work in one process. It needs 220 seconds after it starts.
- The [daily report loop](../docs/daily-inventory.md#can-one-cron-invocation-a-day-keep-up) submits the first date and exits. A later callback can collect that result and submit the second. Another callback must collect the last result.

| Schedule | One command, worst finish | Separate callbacks, worst finish |
| --- | ---: | ---: |
| Every minute | 5 min 39 s | 6 min 14 s |
| Every two minutes | 7 min 39 s | **8 min 14 s** |
| Every five minutes | **13 min 39 s** | **20 min 14 s** |

These are modeled times. The source can become ready at any whole second. One callback can be skipped. Every other callback starts on time. Results are visible exactly at the stated boundary. There is no queue delay, overlapping work, retry or cold start.

For the two-minute case, the first callback can be 119 seconds away. The first result is ready 95 seconds after dispatch begins. Collection and the next dispatch add 20 seconds to the second calculation, so the second result is ready 110 seconds after that callback starts. Both waits round up to 120 seconds. Add 120 for a skipped callback and 15 for the final save. That gives 494 seconds.

Run this in a terminal with Node. Change the assumed times to see when another interval is needed. Keep the callback's own work shorter than the interval.

```sh
node <<'JS'
const dispatch = 5, work = 90, save = 15, due = 480;
for (const period of [60, 120, 300]) {
  const next = seconds => Math.ceil(seconds / period) * period;
  const wait = period - 1; // latest first tick, whole-second arrivals
  const oneMiss = period;
  const start = wait + oneMiss;
  const command = start + 2 * (dispatch + work + save);
  const split = start + next(dispatch + work) + next(save + dispatch + work) + save;
  console.log({ period, command, split, commandLate: command > due, splitLate: split > due });
}
JS
```

To replay the callback order with PostgreSQL, follow the [local setup](../saas-starter/README.md) and run `npm run test:daily -- --timing` in `saas-starter`. The [fixture](../saas-starter/verify-daily.mjs) runs the inventory calculation locally. It advances a simulated clock for submission, settlement and collection. All 42 scenarios produced the same CSV, including late reports. The output shows normal and worst times from an aligned start. `latest` adds the wait before the first callback. `lag` adds seconds before each result becomes readable. On a one-minute schedule, raising this delay from 25 to 26 seconds pushes the worst finish from 434 to 494 seconds.

On your host, skip one invocation before submission and one before collection in separate trials. Compare each promised date with an authorized read by the deadline. Check [overlap and cancellation on Render](https://render.com/docs/cronjobs#single-run-guarantee) or the equivalent policy on your host before relying on the next callback.

## What can I use from a queue replay?

From this directory in the full checkout, replay two recordings with a 250 ms notice limit and a 1,200 ms batch deadline.

```sh
node ../queue-bridge/deadlines.mjs 250 1200
node ../queue-bridge/deadlines.mjs 250 1200 --stdin < ../queue-bridge/measurements/notice-latency-repeat.ndjson
```

Priority met both limits in two of four bursts each time. Look at repeat 8 with the same nine plan seeds and 13 notices.

| Recording | Time to last plan completion | Longest notice wait | Met both |
| --- | ---: | ---: | --- |
| [First](../queue-bridge/measurements/notice-latency.ndjson#L31) | 918 ms | 220 ms | Yes |
| [Second](../queue-bridge/measurements/notice-latency-repeat.ndjson#L31) | 948 ms | 255 ms | No |

Keep both deadlines in milliseconds for [this comparison](../queue-bridge/RESULTS.md#which-bullmq-setups-met-both-deadlines). On the second recording, separate processes met both limits in three of four bursts. Change only the batch limit to one second and just one burst passes. At two seconds all four pass.

- The [batch timer](../queue-bridge/integration/compare.mjs#L187-L224) stops at queue completion. Reports are checked afterward with the same calculation. Leave `comparison.repairedPeakSeconds` and `checks.outputMatched` at `null` until you time verified owner retrieval and compare against an independent answer.
- If each plan becomes one run, `peak.runs` is nine. The [job manifest](../queue-bridge/jobs/plan-allocation.json) specifies 600 seconds and two attempts. The queue's retry count serves a separate purpose.
- Dividing a parallel batch by nine cannot establish `peak.workSeconds`. A plan that can finish in under a second has no positive whole-second lower bound. These recordings give no billable launch times or monthly outcomes. Leave the worksheet unfinished until you can replace every required assumption.

## Try your workload

Keep your profile outside the checkout and replace every assumption in a copy of `example.json`. The example's `true` values apply only to synthetic data. Use only aggregate numbers and booleans. Set unknown checks, workspace totals and comparison inputs to `null`. Never supply records, logs, paths, source, IDs, keys or credentials.

```sh
node fit.mjs --stdin < /path/to/profile.json
node fit.mjs --stdin --json < /path/to/profile.json
node fit.mjs --stdin --share < /path/to/profile.json
```

Keep the input and full report private. `--share` prints a summary to your terminal. It does not publish anything. The share view uses fixed phrases and omits all numbers. Review it before sharing. It can reveal missed deadlines, missing results, failed checks and whether the estimate shows a higher monthly cost. A valid calculation exits zero even when the decision is to stop. Malformed or incomplete profiles exit two.

| Group | Enter |
| --- | --- |
| `peak` | Simultaneous runs in one project, seconds until all results are needed, spacing between repeated bursts and an optimistic whole-second lower bound on calculation work per run. Use a homogeneous job class. |
| `attempt` | Configured timeout and max attempts, estimated launch-to-stop seconds for a success and a failure, and failed launches before each recovered success. Elapsed times accept fractions. [Use groups](#what-if-retries-take-different-amounts-of-time) if durations vary. |
| `month` | Calendar days and disjoint counts of first-attempt successes, recovered successes and runs exhausting every attempt. Each exhausted run has no successful result. Use groups for different retry patterns or a run that stopped early. |
| `size` | Compact UTF-8 JSON bytes for input and return value, bundle bytes and whole encoded deployment request bytes. Include all staged files and bytes across attempts of one run. |
| `workspace` | Projected high points across the entire workspace, including existing deployments, retained and pending files, and downloads on the busiest day. |
| `comparison` | Time the best viable repair on the same peak. Relative to that repair, enter monthly USD cents that would disappear and new costs beyond the usage bill. Shared costs cancel out. |
| `checks` | Record true, false or unknown for each item in the [evidence checklist](CHECKLIST.md). A failed check keeps the existing path. Passing every check only warrants considering a controlled comparison. |

If the repair solved the original issue but still missed the deadline, confirm that you timed the right workload against the right target. Recheck the deadline before changing where the job runs.

If a constraint still rules out a comparison, you can [ask about one blocker](https://primitivesystems.dev/support). Describe the kind of job, the repair you tried and the remaining constraint in general terms. Keep profiles, summaries, logs, code, inputs and identifiers private.

### What if retries take different amounts of time?

Use [grouped.json](grouped.json) when you know how many complete runs followed each pattern. Billing an average duration can change the answer. In this synthetic month 12,000 reports succeed after a 30-second final launch. Of those, 2,400 first have one failed launch.

| Failed launches | Average | Usage for the month | If retiring the old worker saves $90 |
| --- | ---: | ---: | ---: |
| 2,400 at 60 seconds | 60 s | $86.40 | Save $3.60 |
| 1,200 at 5 seconds and 1,200 at 115 seconds | 60 s | $93.00 | Spend $3.00 more |

The second row adds 55 billable seconds to each short failure. That costs another $6.60. The successful launches cost $72 in either case.

```sh
node fit.mjs --stdin < grouped.json
```

Count each run once in your own records. Fetching a receipt adds no run. An automatic retry adds an attempt to the same run. An explicit replay creates another run even when the application delivers only one report. Keep IDs out of the worksheet. Check `recurring` against independent requests for useful work, such as a report due each day. Retries and repeated copies of the same file cannot establish demand.

Keep the same timeout and retry limit for all groups. Replace the fixed durations and outcome counts with `month.groups`. Each entry describes whole runs that share one history. For example, `{"runs":1200,"failedSeconds":[5],"successSeconds":30}` includes the 1,200 successes. Counting them again as first tries would overstate the bill.

- List billable failures in order. Use `[]` for success on the first attempt. Use `null` for the success duration when all attempts failed and all were billable.
- For a **confirmed early stop**, include `"stoppedEarly":true` and `"successSeconds":null`. List at least one failed launch and fewer than the attempt limit. Use this only for a finished run where every launch was billable. Never use it for a missing receipt, an attempt still in progress or a gap in the record.
- Each launch gets its own minimum and rounding. The hold caps the entire run. Enter extra expenses and avoidable costs once for the month. Keep customer IDs, traces and logs out of the file.
- Keep elapsed times in seconds. The peak check also flags cases where the longer runs together could consume the deadline or the interval between peaks. A monthly distribution cannot tell you when they arrived.
- Use up to 200 groups within the 16 KiB input limit. If you only have averages, try short and long failure scenarios before relying on a close estimate. If costs are uncertain, set the relevant comparison fields to `null`.

### What if a timeout ends a run before its last attempt?

A timeout ends the run even when an attempt remains. With a 900-second timeout, a failure measured 1,100 seconds after launch falls outside the 120-second provisioning window plus the timeout. Check the raw times and clock alignment. A later success may belong to a separate replay. A shorter failure alone cannot prove a retry was allowed.

Suppose a month includes 12,000 runs that each succeeded in 30 seconds. At the 60-second minimum that costs $72. Another 360 runs each timed out after one billable launch of 120 seconds. The job allows two attempts. With the same settings as `grouped.json`, replace `month.groups` with this list.

```json
[
  { "runs": 12000, "failedSeconds": [], "successSeconds": 30 },
  { "runs": 360, "failedSeconds": [120], "successSeconds": null, "stoppedEarly": true }
]
```

The failed launches add $4.32, bringing the total to $76.32. Only 12,000 runs returned a result. The calculator withholds the comparison for this month even if later replays deliver every report. Keep the original charges and reconcile deliveries separately.

### Read the numbers

- **Deadline.** Each slot completes at most `floor(deadlineSeconds / workSeconds)` whole jobs by the deadline. Divide the peak count by that capacity and round up. One job longer than the deadline cannot fit at any concurrency.
- **Cadence.** Divide total peak work by the interval between bursts and round up. This estimates the minimum parallelism to avoid accumulating work if that burst recurs indefinitely. The separate monthly check counts only successful computation. Real launch overhead, contention, retries, collection and other traffic add time.
- **Launch timing.** The calculator separately flags estimates that fill the deadline, cadence or monthly project time. It uses raw launch-to-stop seconds without billing minimums or charge ceilings. For either input format it checks the shortest and longest possible bursts from the supplied runs. If only the slower burst fills the available time, the calculator asks you to test it. Monthly totals cannot locate actual failures or model retry waits. Test the real burst.
- **Successful launches.** Measure `successSeconds` from the launch request to the provider stop. The runner must exchange its startup token within 120 seconds of scheduling. The attempt timeout then covers setup, calculation and reporting. The two clocks need to agree for this check. With a 3,600-second timeout, 3,700 seconds can fit. A raw duration of 3,719.1 seconds rounds up to 3,720 before the billing cap. Entering 3,720 as elapsed time triggers review. Check the unrounded timing and exclude queueing and settlement. The hold limits charges across the run.
- **Admission.** Only the backlog overflow is an unconditional admission limit. The work-only staging estimate assumes first-attempt successes. The credit figure for simultaneous acceptance uses the unfinished cap alone. Stage with additional slack and backpressure.
- **Fractional seconds.** Three launches of 1,200.3, 1,200.1 and 1,199.6 seconds occupy exactly 3,600 seconds. The fourth job can miss the queue deadline even though summing those numbers in JavaScript gives 3,599.9999999999995. The worksheet uses the decimal representation of each parsed duration to compare limits. Displayed totals can round. Check the warnings and allow time for scheduling.
- **Last initial start.** For a burst within the backlog cap, consider the first launch of each job. A single slot serves the preceding jobs. The range shows how long they could occupy it using the specified launch durations and monthly outcome counts. For example, five successes at 750 seconds put the sixth start at 3,750 seconds. One failure at 430 seconds among the five brings it forward to 3,430 seconds. A retry gets a fresh queue deadline. The range omits retry competition, other traffic and scheduling gaps. A short first attempt can help the next job start while leaving more work to finish.
- **Billing.** Model only confirmed billable launches. Round each launch up to a second with a 60-second floor and multiply by $0.0001. A run holds and caps its total at `(timeoutSeconds + 60) × maxAttempts` billable seconds. Exclude rejected launches and waived platform failures. Entering zero seconds still bills the minimum. Only count an exhausted run here if all attempts launched and were billable. Use groups for early stops. Recover a missing receipt with the original key. If a run has waived attempts or incomplete records, reconcile it separately and set `comparison.extraMonthlyCents` to `null`. The estimate then covers only the modeled runs. Estimates exclude credits and tax. JSON currency fields use integer microdollars.
- **Comparison.** Monthly cash difference equals estimated usage plus extra operating costs minus avoidable incumbent costs. A positive number means higher spend. The calculator withholds this difference unless outputs match, recovery passes, every modeled run succeeds and both cash inputs are known. It also withholds the difference if a success or a failure followed by another attempt reaches the provisioning window plus the timeout. The usage estimate still reflects the supplied history. Track maintenance time and incident impact separately.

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
