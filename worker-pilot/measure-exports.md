# Will two workers finish before the deadline?

We gave six CSV exports a 200 ms deadline. The replay predicted two workers would make it in all ten batches. The real workers missed it in eight. In each of those eight batches, the last two exports finished late.

## Run it yourself

You need Bash or Zsh and Node 24.24+ on 24.x or 26.15.1+ on 26.x. There are no packages to install. Run this from the repository root.

```sh
node worker-pilot/measure-exports.mjs --compare
```

This prints one JSON line. `replayLate` counts predicted misses with a shared queue, `partitionLate` counts them with jobs split in advance, and `splitLate` counts measured misses.

This second command times a single worker and sends fresh timing rows through the [CLI](../docs/how-many-background-workers.md) to compare one to four slots.

```sh
set -o pipefail
node worker-pilot/measure-exports.mjs | node examples/first-worker.mjs --size 200 4
```

Both commands use synthetic data in private temporary folders, then remove them. Expect different timings on your machine. You can also try the [browser demo](https://primitivesystemsdev.github.io/examples/) or read the [source](measure-exports.mjs).

## What we timed

Each batch had six monthly CSVs of 100,000 rows, all ready at once. One worker ran them first, using a fresh Node process per export. We timed each run through process exit and reply parsing, rounded up to a whole millisecond, and gave those times to the replay.

Then we ran the batch again with two workers. Each had its own SQLite file and three alternating exports, so they never competed for a row. The 200 ms clock started after the requests were staged and included process launches. We chose that tight budget for illustration.

## Follow the first run

Here’s how the shared queue assigned the six jobs in our first Node 24.24.0 replay. A and B each take the next job as soon as they finish one.

| Export | Arrival and run time (ms) | Slot | Predicted finish |
| --- | --- | --- | --- |
| 1 | `0,64` | A | 64 ms |
| 2 | `0,66` | B | 66 ms |
| 3 | `0,61` | A | 125 ms |
| 4 | `0,65` | B | 131 ms |
| 5 | `0,61` | A | 186 ms |
| 6 | `0,61` | B | 192 ms |

One worker took 376 ms on a single clock. The six durations add up to 378 ms because we rounded each one up separately. Both models predicted 192 ms with two, leaving 8 ms to spare. The real pair took 218 ms and finished two exports late.

## Check all ten

We alternated five runs each on Node 24.24.0 and 26.15.1, using one arm64 Mac and low-priority processes. Here are the ranges across [all ten batches](measurements/six-exports.ndjson).

| Setup | Last export finished | Batches with late exports |
| --- | --- | --- |
| One worker, measured | 371–389 ms | 10 |
| Two slots sharing a queue, predicted | 188–199 ms | 0 |
| Two slots with jobs assigned up front, predicted | 188–202 ms | 1 |
| Two workers with jobs assigned up front, measured | 199–219 ms | 8 |

The real pair took 2 to 26 ms longer than the shared queue predicted. Even the model with the same job assignments predicted nine batches would finish on time. Seven of those nine missed the deadline.

Both models assume that each job takes as long as it did on its own. We didn’t isolate the cause of the gap. The single worker always ran first, and we didn’t measure contention for the CPU.

All six export receipts matched on ID, month, row count, byte count and SHA-256 in every run, including the late ones. Correct files can still finish late.

## Before you add a worker

1. Time your own exports with one worker.
2. Replay them against your real deadline and note the spare time.
3. Run the two-worker setup repeatedly and record the last finish and late count.
4. Add the steps we left out, including request insertion, authentication, retries, the web server and delivery.
5. Add the worker only if those measured runs meet your deadline.
