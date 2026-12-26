# How many background workers do I need?

Six report requests arrive within ten seconds. The longest takes 45 seconds to run, and each is due 60 seconds after its request. One worker finishes five of them late. Two workers still miss one deadline by two seconds. Three meet them all, and a fourth does not improve the slowest result.

| Report | Arrives | Runs for |
| --- | --- | --- |
| A | 0 s | 45 s |
| B | 0 s | 30 s |
| C | 0 s | 18 s |
| D | 5 s | 12 s |
| E | 10 s | 10 s |
| F | 10 s | 15 s |

Not sure you need a queue at all? [Start with one report](https://primitivesystemsdev.github.io/examples/where/#report) and change the answers to match your app. The replay below only compares how many jobs to run at once.

[Try two or three slots in a browser](https://primitivesystemsdev.github.io/examples/) or [build an offline copy](../worker-pilot/guide/README.md). Both use the same FIFO calculation as the CLI.

To compare these workers inside a chat, [run the local MCP App](../examples/worker-planner/README.md). Try the example with a deadline of 44,000 ms. Report A runs for 45 seconds even when it starts immediately. A larger pool alone can’t fix that. Shorten or split that job, or change its deadline.

## Follow report F

A slot runs one export at a time. Reports start in arrival order, with ties in input order.

With two slots, A and B start at 0. C starts at 30, D at 45 and E at 48. F starts at 57 and ends at 72, which is 62 seconds after it arrived. With three slots, F starts at 30 and ends at 45, a total of 35 seconds.

| Slots | Late | Slowest total |
| --- | --- | --- |
| 1 | 5 | 120 s |
| 2 | 1 | 62 s |
| 3 | 0 | 45 s |
| 4 | 0 | 45 s |

Totals include waiting and running.

## Run the demo

The two demos answer different questions. `where` checks where one 90-second report can finish after the tab closes. `size` replays the six shorter reports above. It tries one to four slots with a 60-second deadline for each report.

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x. Pick one option.

**GitHub CLI extension.** On macOS or Linux, check `gh extension list` for `primitivesystemsdev/gh-first-worker`. With [v1.9.0](https://github.com/primitivesystemsdev/gh-first-worker/blob/dc652674bf6190f712325d67b52545b72b95eea7/README.md#install) (`dc652674`) or later, run both commands.

```sh
gh first-worker where --demo
gh first-worker size 60000 4 --demo
```

Already have an older version? Keep it. You can run `size` from v1.3.0 (`9624a51b`) onward. Use npm for any command you’re missing.

**npm.** With npm 11 and Bash or Zsh, these commands download a zero-dependency CLI, which then uses no network.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.32.0 --where --demo
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.32.0 --size 60000 4 --demo
```

For `size`, three slots meet all six deadlines. For `where`, expect `"path":"local_worker"`. For report A, try [your own seven answers](../examples/first-worker-package/README.md#where-should-a-90-second-report-run). If your request allows 45 seconds plus overhead and the job may stop with the request, set `mayRunInRequest` to `true`. The path becomes `inline`.

If your queue already meets the deadline, set `existingQueueMeetsDeadline` to `true` and keep it. If it misses, replay your timings before replacing it. More slots may be enough.

## Try a real export

[Measure six 100,000-row exports](../worker-pilot/measure-exports.md) on your machine. In ten trials the replay always predicted two slots would fit a 200 ms deadline. The split across two real queues missed it in eight trials.

## Use your own timings

Save a local `timings.csv` with two numbers per line. Keep private data out of shell history.

Each row is arrival, then run time without queue wait, in whole milliseconds. Measure arrivals from one common zero and keep them in order. Leave out headers, IDs, quotes, blank lines and leading zeros. Arrivals can be 0 to 86400000, and runs and the deadline 1 to 86400000. Use LF or CRLF. The limits are 10,000 rows, 256 KiB and 64 slots.

**GitHub CLI extension.** With v1.3.0 or later installed, run this in the folder that holds the file. Skip the npm steps.

```sh
gh first-worker size 60000 4 < timings.csv
```

**npm.** Without the extension, install the CLI in a fresh directory outside your app. These commands create one under your home folder. Stop if any step fails.

```sh
size_dir=$(mktemp -d "$HOME/queue-replay.XXXXXXXX") &&
cd "$size_dir" &&
printf '%s\n' '{"private":true}' > package.json &&
npm install --ignore-scripts --no-save --no-audit --no-fund --workspaces=false @primitivesystemsdev/first-worker@0.32.0
```

Check the install with the demo data on stdin. Expect the same JSON as the demo.

```sh
printf '%s\n' \
  '0,45000' \
  '0,30000' \
  '0,18000' \
  '5000,12000' \
  '10000,10000' \
  '10000,15000' |
  ./node_modules/.bin/primitive-first-worker --size 60000 4
```

From this directory, run `./node_modules/.bin/primitive-first-worker --size 60000 4 < "/path/to/timings.csv"` with the path to your file. Either CLI reads the file locally and prints aggregate timings.

For either option, record a real busy window. Account for every attempt, including failures and unfinished jobs. An unfinished job's elapsed time is only a minimum, so follow every arrival through to completion. If some times are missing, a replay of the remaining jobs can be too optimistic.

### Capture arrivals before they queue

If a single Node process sees both the incoming requests and the start of each task, [record just the timing pairs](../worker-pilot/observe.mjs). From the checkout root, this example holds two jobs until both have arrived.

```js
import { createWindow } from "./worker-pilot/observe.mjs";
import { setTimeout as delay } from "node:timers/promises";

const batch = createWindow();
const a = batch.arrive();
await delay(5);
const b = batch.arrive();
await a.run(() => delay(30));
await b.run(() => delay(20));
process.stdout.write(batch.csv());
```

Call `arrive()` once per incoming request. Wrap only the actual work in `run()`. Job B waits for A here. Counting that wait inside B’s run time would charge it twice in a replay.

The helper keeps elapsed times in memory. It rounds arrivals down and run times up to whole milliseconds, with a minimum run time of 1 ms. A failed task still contributes its run time and passes its error back to the caller. `csv()` refuses an unfinished window. For workers running in other processes, collect equivalent timings from the queue and worker logs.

## Read the JSON

- `firstOnTimeSlots` is the lowest tested count that meets every deadline, or `null`. The demo gives 3.
- `lateEvenWithoutWaiting` counts runs longer than the deadline. [More slots cannot fix those](#before-you-add-workers).
- `comparisons` has one summary per slot count, including `maxTotalMs`. The p95 uses nearest rank, so below 20 rows it equals the maximum. A p95 below the target can still hide a late job in a larger sample. Check `late` as well.

## Before you add workers

On two slots, report F waits 47 seconds and runs for 15. The run fits in 60 seconds, so cutting the wait can fix it. A 75-second report would be late even if it started at once. Shorten or split that job, or change its deadline.

You can check both cases with [a small script](../examples/worker-deadlines.mjs) from the checkout root. Each group is jobs x seconds each @ seconds until due.

```sh
node examples/worker-deadlines.mjs 1x75@60
node examples/worker-deadlines.mjs 1x45@60 1x30@60
```

| Jobs | `decision` | `slotLowerBound` |
| --- | --- | --- |
| One 75-second report | `shorten-or-split-a-job` | `null` |
| Reports A and B | `one-slot-misses` | 2 |

The script assumes every job is ready now and startup takes no time. Test the lower bound under load before you plan around it.

The replay assumes an empty queue, instant startup, no automatic retries, independent slots and constant run times. Real exports share a database, CPU and memory, so extra workers can slow every run. Cold starts add time too. Treat the answer as a count to test under load, then measure again.

The [first worker tutorial](first-worker.md) covers a single SQLite worker. Do not point a second worker at that queue unless each job is claimed exclusively, or both may run the same export.

For a lower bound based on your deadline, see the [worker pilot](../worker-pilot/README.md).
