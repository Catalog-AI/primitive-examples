# Catch up hourly reports after a worker restart

New York has two 1 a.m. hours on November 1, 2026. A worker was down for
both. Which reports do you run when it comes back?

[Croner](https://github.com/Hexagon/croner) finds the next hour after the
last saved UTC boundary. A [Primitive worker](../first-worker-package/README.md)
counts a fixed set of synthetic events in a separate process. The app saves
the result and advances its timestamp in one SQLite transaction.

For three events, counting inline is simpler. Use this pattern for a slow,
repeatable calculation that needs to finish after the calling process exits.
The clock is fixed. You can try the restart any day.

## Recover the first reply

Use a private, persistent directory on one machine. From the repository root
with Node 24.24+ on 24.x or 26.15.1+ on 26.x and npm 11, review
[the two packages](package-lock.json), [the calculation](count.ts) and
[the caller](reports.mjs). The install fetches the packages. Everything
else in this exercise runs locally. Use Bash or Zsh.

```sh
cd examples/hourly-reports
npm ci --ignore-scripts --engine-strict
npm run setup
```

Review the generated `first-job/job.json` and worker before continuing.
Save the first request and deliberately discard the reply.

```sh
node reports.mjs save > /dev/null
```

Close the terminal. Return to the same directory in another terminal.
Check what was saved before starting a worker.

```sh
node reports.mjs next
```

Expect `pending` and exit 1. The report is still unfinished. Run only the
ID in that reply, then recover the result after the worker exits.

```sh
node first-job/worker.mjs work-next --id hourly-v1-2026-11-01T05-00-00.000Z
node reports.mjs next
```

Expect `recorded` with a count of 1. If you miss that reply, use
`node reports.mjs status`. This reads the app's saved reports without
starting a worker or submitting another request.

## Finish the second hour

```sh
node reports.mjs save
```

For the second `pending` reply, run its ID. This time, discard the worker's
reply and the app's confirmation.

```sh
node first-job/worker.mjs work-next --id hourly-v1-2026-11-01T06-00-00.000Z > /dev/null
node reports.mjs next > /dev/null
node reports.mjs status
```

Expect `complete` and two rows. An event at exactly 05:00 UTC belongs
to the second interval. Neither report includes its end.

| Start UTC | End UTC | Local end in New York | Events |
| --- | --- | --- | ---: |
| 04:00 | 05:00 | 1 a.m. EDT | 1 |
| 05:00 | 06:00 | 1 a.m. EST | 2 |

Repeating `save` or `next` now returns both rows. The hourly expression
is `0 * * * *`. A daily schedule at 1 a.m. has different behavior.

## When progress stops

- `pending` means no result has been saved. Check for a running worker
  before starting one. An interrupted calculation can run again.
- `conflict` means the saved ID has different input or a different job
  definition. Stop and inspect the original request. Use a new series
  and worker directory for changed work.
- `unknown` means the caller could not verify the original request.
  Check the same disk, `first-job/` and `hourly-v1.sqlite` before retrying.
  A missing reply alone tells you nothing about whether the save committed.

The sample rebuilds identical input bytes from fixed events. For changing
data, freeze each interval's input before submission, decide how to handle
late events and scope IDs by owner and report. Keep one operator, one
private SQLite queue and the app database together on persistent storage.
A timer or a fresh serverless filesystem by itself cannot recover this state.

## Compare a saved result before choosing hosting

Skip this step if you will keep the local worker. Once both reports are
complete, `last-input` checks the latest request against the original
worker and writes its exact synthetic input. Keep the same shell.

```sh
umask 077
scratch=$(mktemp -d "${TMPDIR:-/tmp}/hourly-report.XXXXXXXX") &&
stage="$scratch/review" &&
cli="$PWD/node_modules/.bin/primitive-first-worker" &&
node reports.mjs last-input > "$scratch/input.json" &&
"$cli" --stage-job hourly-v1-2026-11-01T06-00-00.000Z count "$stage" < "$scratch/input.json" &&
cat "$stage/jobs/"*
```

Read the calculation, schema and wrapper. If you trust them, run the
comparison locally.

```sh
"$cli" --compare-job "$stage" < "$scratch/input.json"
```

Expect `"matchesSavedResult":true`. This checks one saved calculation.
Your app still owns the schedule, frozen inputs and saved reports. To
[check the run budget offline](../first-worker-package/README.md#take-a-finished-calculation-to-a-serverless-app),
use the same stage and replace `jobs/measure.ts` with `jobs/count.ts` in
the build commands. No upload or account is needed for this comparison.
