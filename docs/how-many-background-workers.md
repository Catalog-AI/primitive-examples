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

[Try two or three slots in a browser](https://primitivesystemsdev.github.io/examples/) or [build an offline copy](../worker-pilot/guide/README.md). Both use the same FIFO calculation as the CLI.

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

You need Bash or Zsh, npm 11, and Node 24.24+ on 24.x or 26.15.1+ on 26.x. This downloads a zero-dependency CLI, which then uses no network. It replays the table with a 60-second deadline and one to four slots.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.18.0 --size 60000 4 --demo
```

## Try a real export

[Measure six 100,000-row exports](../worker-pilot/measure-exports.md) on your machine. In ten trials the replay always predicted two slots would fit a 200 ms deadline. The split across two real queues missed it in eight trials.

## Use your own timings

Use a fresh directory outside your app. This creates one under your home folder and installs the CLI there. Stop if any step fails.

```sh
size_dir=$(mktemp -d "$HOME/queue-replay.XXXXXXXX") &&
cd "$size_dir" &&
printf '%s\n' '{"private":true}' > package.json &&
npm install --ignore-scripts --no-save --no-audit --no-fund --workspaces=false @primitivesystemsdev/first-worker@0.18.0
```

First check the built-in example against the same data on stdin. Both commands should give the same JSON.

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

For your own data, save a local file with just the two numbers per line. Run `./node_modules/.bin/primitive-first-worker --size 60000 4 < timings.csv` in the same directory. The command reads the file locally and prints aggregate timings. Avoid putting private data in shell history.

Each row is arrival, then run time without queue wait, in whole milliseconds. Measure arrivals from one common zero and keep them in order. Leave out headers, IDs, quotes, blank lines and leading zeros. Arrivals can be 0 to 86400000, and runs and the deadline 1 to 86400000. Use LF or CRLF. The limits are 10,000 rows, 256 KiB and 64 slots.

Record a real busy window. Account for every attempt, including failures and unfinished jobs. An unfinished job's elapsed time is only a minimum, so follow every arrival through to completion. If some times are missing, a replay of the remaining jobs can be too optimistic.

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
- `lateEvenWithoutWaiting` counts runs longer than the deadline. More slots cannot fix those, so shorten the job or change the deadline.
- `comparisons` has one summary per slot count, including `maxTotalMs`. The p95 uses nearest rank, so below 20 rows it equals the maximum. A p95 below the target can still hide a late job in a larger sample. Check `late` as well.

## Before you add workers

The replay assumes an empty queue, instant startup, no automatic retries, independent slots and constant run times. Real exports share a database, CPU and memory, so extra workers can slow every run. Cold starts add time too. Treat the answer as a count to test under load, then measure again.

The [first worker tutorial](first-worker.md) covers a single SQLite worker. Do not point a second worker at that queue unless each job is claimed exclusively, or both may run the same export.

For a lower bound based on your deadline, see the [worker pilot](../worker-pilot/README.md).
