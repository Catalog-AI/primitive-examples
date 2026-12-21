# Why does an idle BullMQ worker keep Postgres awake?

Look at **the longest gap between SQL statements**. A queue can have no runnable jobs and still check for new work and abandoned claims. On an otherwise quiet database with a five-minute idle timeout, even one query every 30 seconds can matter.

[A Scani maintainer raised this issue while moving eleven schedules from Redis to PostgreSQL](https://github.com/taskforcesh/bullmq/issues/4601). BullMQ [changed the limit on waits for a future job](https://github.com/taskforcesh/bullmq/pull/4644). The [stalled-job check](https://github.com/taskforcesh/bullmq/issues/4632) uses a separate timer. Changing only the first timer can cut query volume while leaving the database awake.

## Reproduce this without a cloud account

Run from this directory with local Docker, Compose v2 or later and a POSIX shell. The build downloads pinned Node and Postgres images and packages from npm. The comparison runs on loopback with synthetic data, a fresh non-superuser role and a separate database for each case. No application URL, database password or job payload is needed.

```sh
sh run.sh smoke
sh run.sh > results.json
```

The short run checks the setup with compressed timers. Use the second command for the tables below. Allow about seven minutes on a warm build. The script removes its Compose project and temporary files on exit. It emits counts and timings. SQL logging is confined to disposable databases. Never enable blanket statement logging on a customer database for this test.

## Which timer is doing the work?

The [lab](lab.mjs) uses BullMQ's [PostgreSQL backend](https://docs.bullmq.io/guide/postgresql), one worker slot and a separate producer. For the future-job cases, the next job is due in 20 minutes. The producer disconnects before the measurement. Each case receives a new job at the end and must return the expected result.

One local run with Node.js 24.20.0, PostgreSQL 17.12 and pg 8.23.1. Each window lasted about 335 seconds. All rows use BullMQ 6.7.14 except the pinned 6.2.0 comparison.

| Case | SQL statements | Recovery checks included | Longest quiet period |
| --- | ---: | ---: | ---: |
| Empty queue, defaults | 279 | 11 | 5.01 s |
| Future job, 6.2.0 defaults | 143 | 11 | 10.02 s |
| Future job, defaults | 11 | 11 | 30.03 s |
| Empty queue, `drainDelay: 3600` | 11 | 11 | 30.02 s |
| Future job, `stalledInterval: 320000` | 1 | 1 | 318.32 s |
| Future job, worker started on demand | 0 | 0 | 335.00 s |

The default empty queue checks for work after a five-second wait. In the older version, a future job led to a ten-second polling cycle. Each cycle can issue several SQL statements. The newer version lets the worker wait longer for a future job. The remaining statements in that case were all recovery checks.

The [summary](summarize.mjs) counts statements inside each observed window, including separate statements in the same polling cycle. It clips the first and last quiet periods to the window. A quiet period is an opportunity for a database to suspend. No database was actually suspended here. Other connections, scheduled work, reconnects and [provider settings](https://neon.com/docs/introduction/scale-to-zero) affect whether it does.

## What would a longer wait cost?

Each recovery case leaves one job active under a 30-second lock and closes the owner. A replacement starts immediately. The test measures from the first claim to the next handler start for that same job ID.

The default 30-second stalled check restarted the job after **30.03 s**. With the interval raised to 320 seconds, the restart took **320.04 s**. Both returned 42. The longer quiet period came with a slower retry.

The scan has a marking phase and a reclaim phase. The result depends on when the first scan sees the claim. Treat these times as one observed sequence, never an upper bound. Keep stalled-job recovery enabled.

## Can a scheduled job run without a resident worker?

All three schedule cases enqueue one job due 335 seconds later. The first keeps a worker listening. The other two start a worker from a timer in the test process. This models the timing of an external trigger. It excludes process boot, platform scheduling jitter and a database cold start.

| Worker availability | Start relative to the due time |
| --- | ---: |
| Always listening | +24 ms |
| Started at the due time | +40 ms |
| Started 60 seconds late | +60,045 ms |

Both timer-driven cases logged zero SQL statements while the worker was absent. The last case deliberately misses the wake-up by one minute. The queue cannot start a job on its own.

If a platform scheduler already starts a short-lived worker reliably, try it first. Verify missed ticks, overlapping starts and recovery when a worker dies halfway through the batch. With interactive submissions, measure what happens after the connection listening for notifications has closed. Scani [tested a longer wait](https://github.com/MGrin/scani-oss/pull/511) and [added a separate wake-up for user requests](https://github.com/MGrin/scani-oss/pull/514).

## Choose the smallest change

- **An already active database** may have little idle time to recover. Check existing provider activity and queue latency before changing anything.
- **A quiet scheduled queue** needs a reliable wake-up and a recovery deadline. Compare both against the limits your users can tolerate. `drainDelay` uses seconds. `stalledInterval` uses milliseconds.
- **A slow calculation inside the worker** is a separate problem. [Compare a worker thread with isolated execution](../../queue-bridge/RESULTS.md). Moving a calculation to Primitive leaves the original worker’s polling in place.
