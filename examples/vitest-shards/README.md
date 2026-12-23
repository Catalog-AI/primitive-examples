# How many Vitest shards do I need?

Two shards with the same file count can finish minutes apart. Give this planner a time budget and two or more Vitest JSON reports. It keeps each file intact, tries different runner counts and writes a plan that Vitest can use through its [custom sequencer](https://vitest.dev/config/sequence#sequence-sequencer).

## Try a 200-file suite

Use Node 24.20+ on the 24.x line and npm 11. From this directory, install the TypeScript SDK, run the tests and try the seeded simulation. The tests and demo run offline without an account.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run demo
planner=$PWD
```

The demo samples eight synthetic timings per file. With 1,000 trials and a 7,000 ms budget, 12 shards miss the target. The first fit is **13 shards**. Its simulated p95 is 6,711 ms and its slowest historical replay is 6,722 ms. The demo only prints a comparison.

## Make a plan for your suite

In the same shell, change to the root of your Vitest project. Use one project, pool and sequence group. Run the full suite on comparable hardware with file parallelism off. Keep these private reports outside your checkout. Stop if either run fails.

```sh
history_dir=$(mktemp -d "$HOME/.vitest-history.XXXXXXXX") &&
plan="$history_dir/request" &&
./node_modules/.bin/vitest run --no-file-parallelism --reporter=json --outputFile="$history_dir/a.json" &&
./node_modules/.bin/vitest run --no-file-parallelism --reporter=json --outputFile="$history_dir/b.json" &&
node "$planner/plan.mjs" prepare "$plan" 60000 4 1000 "$history_dir/a.json" "$history_dir/b.json" &&
node "$planner/plan.mjs" local "$plan"
```

Here `60000` is the budget in milliseconds, `4` is the maximum shard count and `1000` is the trial count. Use 2–12 complete, passing reports with the same 2–2,048 files and no skipped tests. Set the maximum to 1–16, up to the file count. Use 100–100,000 trials. Prepare a fresh directory for each new comparison.

`selected` is the smallest tested count whose simulated p95 **and** slowest replay fit. A `null` means no plan was written. If one file exceeds the budget on its own, adding runners cannot split it.

## Run the planned shards

Tested with Vitest 5.1.2. Copy [sequencer.mjs](sequencer.mjs) beside your Vitest config at an unused path. Add the import and merge this `test.sequence` setting into your config.

```js
import { defineConfig } from "vitest/config";
import PlannedShards from "./sequencer.mjs";

export default defineConfig({
  test: { sequence: { sequencer: PlannedShards } },
});
```

For `selected: 3`, run all three below or give each runner one index in CI. Adjust the count and indices together for your result. For one runner, run the full suite without `--shard`.

```sh
export VITEST_SHARD_PLAN="$plan/plan.json"
./node_modules/.bin/vitest run --no-file-parallelism --shard=1/3 &&
./node_modules/.bin/vitest run --no-file-parallelism --shard=2/3 &&
./node_modules/.bin/vitest run --no-file-parallelism --shard=3/3
```

Use the same checkout and private `plan.json` on each runner. It contains relative file names. The runners need only that plan and the sequencer alongside their normal dependencies. Sharded runs reject a changed count, a different file set or file parallelism. A change inside an existing file can still invalidate the timings. Measure again after suite or machine changes.

## What does the budget cover?

Vitest reports the span from the first test start to the last test finish in each file. Durations round up to at least 1 ms. The planner assigns the longest average file first to the lightest runner, then repeats. Each trial samples a timing independently for every file and uses that same draw across all candidate plans. The reported percentiles describe the busiest runner's total across those trials.

Files can slow down together. The planner also replays each original report intact and checks the worst runner across those replays. A small history can miss future slowdowns. This heuristic assumes simultaneous runners with serial files. Allow extra time for machine startup, transforms, setup, teardown and contention. Check actual CI elapsed times before changing your runner count.

## Optional Primitive job

Keep small comparisons local. If a larger simulation needs to finish after you close the terminal, the same [job](jobs/vitest-shards.ts) can run on Primitive. After `prepare`, you can skip `local` for that request. Vitest and your tests stay on your machines. Only use non-sensitive timings. Inspect the numeric job input with `node "$planner/plan.mjs" input "$plan"`. It contains the duration matrix, maximum shard count and trial count.

Custom runs use workspace credit. Use a private request directory with one trusted operator. [Validate the job offline](../../docs/validate-typescript.md) with a separate verified CLI and the approved esbuild 0.28.2 in the planner app. Keep this example's SDK pin. The operator commands assume you already deployed and activated the reviewed job in an isolated development project. Keep other writers out. Submission uses the active version and cannot pin it atomically. Stop if a change during submission would be unacceptable.

Have your secret manager supply `JOBS_API_KEY` with only read and run permissions to the operator commands. Keep it out of test runners, files and logs. Review the workspace, project, version, bundle digest, request and maximum credit before deciding whether to start a run.

```sh
node "$planner/hosted.mjs" review "$plan"
```

Only after approval, replace `APPROVAL` with the exact value printed by `review`. The submit command saves the attempt before sending the request. Wait for a receipt before running `read`. Keep the directory across restarts. Each read checks the saved run once and writes the same local plan on success. A read-only key for that project works for `read`.

```sh
node "$planner/hosted.mjs" submit "$plan" APPROVAL
node "$planner/hosted.mjs" read "$plan"
```

**Lost the reply?** Check Runs first. A second `submit` stops. If there is no receipt, the first attempt is under an hour old and a late start is acceptable, `node "$planner/hosted.mjs" recover "$plan" APPROVAL` reuses the original input and key. It can start the first run if the initial request never arrived. Otherwise reconcile in Runs. Keep the original request and key intact.
