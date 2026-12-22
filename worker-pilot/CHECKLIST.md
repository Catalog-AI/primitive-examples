# A timed comparison for one recurring job

Keep your completed worksheet private. Use synthetic inputs with realistic sizes and distributions. Set a timebox before starting and stop the clock at each milestone, even if the result is blocked. The suggested blocks cover an initial local screen. A workload with longer runtimes or a monthly cadence needs more observation.

## First ten minutes · decide whether to continue

- [ ] **recurring** — Identify the job's cadence, largest synchronized burst, completion deadline and consequences of a late, wrong or duplicate result. Record incident count over a stated period, on-call time and costs that could actually disappear.
- [ ] **selfContained** — Identify a finite TypeScript calculation with pure JavaScript dependencies. Node 24 runs this worksheet locally. The application can supply a versioned snapshot and retain all database access, network calls, identity checks and effects. Stop if this requires live queries, arbitrary network access, native modules or a larger payload.
- [ ] **dataApproved** — Confirm authority for non-sensitive data and US processing. Keep credentials, personal data and private business inputs out of the exercise. Check file ownership and required retention before continuing.
- [ ] [Check the runtime and other jobs in the project](README.md#before-you-enter-timings). Compare the same trusted calculation on ordinary Node and with `--jitless`. Include other work due in the same interval when you check the single project slot.
- [ ] Record the minimum acceptable result, deadline, expected delivery count, maximum spend and rollback trigger in advance. From `worker-pilot/`, run `node fit.mjs --stdin < /path/to/profile.json` with your own aggregate assumptions. Without `--stdin` the calculator always uses the synthetic example. If the optimistic capacity check fails, stop here.
- [ ] Before a hosted comparison, confirm workspace credit and remaining project budget separately. At every admission both must still cover all simultaneous holds after earlier charges, even for short jobs. Check unfinished work, schema and deployment headroom. The worksheet cannot predict shared capacity for the daily peak or full month. A successful test launch cannot establish recurring capacity. Keep the current queue while capacity is unconfirmed.

## Next twenty minutes · measure a fair alternative

- [ ] **problemAfterRepair** — Time the existing path and a competent repair. For CPU starvation, test a bounded worker thread or separate process. If short jobs still wait when all plan slots are occupied, [compare priority with a reserved slot](../queue-bridge/RESULTS.md#should-notices-have-their-own-queue). For a short database-only write, test a transaction and uniqueness constraint. For receipt loss, test idempotency and lookup at the destination. For an idle worker, try a scheduled command on your current host. Test a missed tick and include the cost of any scheduler you still need. Mark false if the repair solves the recurring problem.
- [ ] **outputMatched** — Run the same frozen input revision on the repair and the extracted local calculation. Use the same machine and concurrency budget. Include typical and peak fixtures, malformed input and boundary sizes. Compare both against an independent expected answer, including business totals and ordering.
- [ ] Capture elapsed time from enqueue to verified owner retrieval, time spent computing, peak memory, attempts and distinct committed effects. Record cold runs separately and repeat the same burst at least three times. Keep raw observations private and report the range. Do not infer tail percentiles from a few runs.
- [ ] Record time to first working local comparison, edits needed, any assistance, and whether the team can reproduce it independently. Save the fixture generator, version, commands, expected result and environment in the team's own project.

## Next fifteen minutes · exercise failure and rollback

In the full examples checkout, review the [local SQLite exercise](../examples/worker-crash.mjs). Run these commands from `worker-pilot/`. Skip this optional exercise if you copied only the worksheet.

```sh
node ../examples/worker-crash.mjs
node ../examples/worker-crash.mjs --duplicate
```

Both commands succeed. Each reports two worker exits, 42 then 0, and the same output hash. The first writes once and the second writes twice. Passing this exercise only validates the fixture. Repeat the following tests in your own disposable harness.

- [ ] **recoveryPassed** — Terminate a worker before and after commit. Lose the submission reply and a completion notification. Recover by the original request key and version. Verify one intended effect in the destination's records, reject changed inputs and stale revisions, and show the right owner can retrieve the verified result. Deny another tenant and a revoked user. Exercise expiry and copy required files before retention ends.
- [ ] [Skip a scheduled callback](README.md#can-a-two-minute-schedule-meet-an-eight-minute-deadline). Compare promised dates with verified, on-time deliveries, including dates with zero submissions. Set `recoveryPassed` to `false` for a missed obligation or `null` if unverified. Both withhold the cash comparison.
- [ ] **rollbackPassed** — Disable new routing to the candidate. Reconcile or drain outstanding operations by key before admitting them elsewhere. Preserve the original result location and access checks. Send a fresh synthetic run through the old path and verify one correct result. An unresolved prior submission stays pending.
- [ ] Time the recovery and rollback. Record who owns exceptions, extra infrastructure, ongoing maintenance and unresolved risks. Re-run the calculator with the evidence. Review the output of `--share` before deciding whether to disclose it.

## Record the decision

Keep the local repair when it meets the requirements. List missing evidence when the answer is uncertain. A passing worksheet only identifies a candidate for further comparison. Shared capacity, runtime performance and actual charges remain unverified. Keep deployment and any billable test outside this exercise.
