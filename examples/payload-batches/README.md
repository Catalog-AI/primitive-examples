# Why does a Payload job wait when another job has already finished?

A `jobs:run` process selects a batch. By default the jobs in that batch can run together. Finishing one does not open a slot for a later arrival. The process waits for the whole batch. With `--cron`, the CLI skips ticks while the previous run is active.

In this example an urgent job waited **2,747 ms** behind a slow asynchronous task. Raising the batch limit from 2 to 10 gave a wait of 2,759 ms. Two processes taking one job each cut that wait to 753 ms. The slow job spent the time waiting on a message. It did no expensive computation.

## Reproduce the timing

Run from this directory with local Docker, a recent Compose v2 and a POSIX shell.

```sh
./run.sh
```

The first build downloads the pinned images and npm packages. The experiment uses Payload 3.96.0 with its PostgreSQL adapter, PostgreSQL 17.12 and Node 24.24.0. It runs the [actual CLI](https://github.com/payloadcms/payload/blob/v3.96.0/packages/payload/src/bin/index.ts) in child processes and checks each job in the database. The containers share an isolated loopback interface with no published ports. The script creates disposable credentials and removes its own containers, local Compose image and database volume on exit. No app checkout, account or service keys are needed.

Allow about a minute after the build. Each line of JSON describes one configuration. A failed task, missing sample, incomplete run or timeout exits nonzero. Specific timings are observations, never pass criteria.

## Read one run

The [driver](run.mjs) warms each runner and schedules it once a second. We queue two jobs on `default`, a long task we can hold open and a quick one called `fast`. After the long task starts, an `urgent` job arrives on a second queue. Then `late` arrives on `default`. Both arrivals use the same short handler. We wait another 2.2 seconds before releasing the long task.

| Runner layout | Max jobs per call | `fast` | `urgent` | `late` |
| --- | ---: | ---: | ---: | ---: |
| One, both queues | 2 | 916 ms | 2,747 ms | 2,703 ms |
| Two, both queues | 1 each | 944 ms | 753 ms | 1,712 ms |
| Two, one per queue | 1 each | 3,975 ms | 777 ms | 3,733 ms |
| One, both queues | 10 | 961 ms | 2,759 ms | 2,728 ms |

Values are job creation to handler entry on one local Linux arm64 host. The app container had two CPUs available in every case. We added a second process and database pool for the two-runner cases. Limits bound each call, so two one-job runners can process the same number of jobs at once as one two-job runner.

- **One runner.** The long and fast jobs shared a batch. The fast job completed before release. Neither later job started during the hold. Raising the limit made room for more jobs at selection time. The later two had not arrived yet.
- **Two shared runners.** Both queues were eligible for the next scan. With a free runner and the urgent job arriving first, all three short jobs finished before release. A backlog of older work can change the result. There is no priority guarantee.
- **Two dedicated runners.** The urgent runner worked independently. It could not take the fast job waiting on `default`, which started almost three seconds later than with two shared runners.

The [handler](payload.config.js) also ran a 50 ms timer during the hold. Its largest observed gap was 76 ms across these four cases. In each single-runner case the CLI made zero additional selection attempts while we waited. Timer progress helps distinguish blocked JavaScript from waiting for the [batch to settle](https://github.com/payloadcms/payload/blob/v3.96.0/packages/payload/src/queues/operations/runJobs/index.ts).

## Choose a repair

For an occasional backlog, first check how often [Payload runs the queue](https://payloadcms.com/docs/jobs-queue/queues). Without `--cron`, each `jobs:run` invocation runs once. Check any external scheduler separately. In the pinned CLI, `--limit` controls batch size. `--concurrency` does not configure an automatically replenished pool.

If the problem is later arrivals and both job types can share workers, try two copies of the following command in a disposable app. Use your normal project runner. The six-field schedule here is for the lab.

```sh
pnpm payload jobs:run --all-queues --limit 1 --cron '* * * * * *'
```

For an urgent deadline that must hold even through a backlog of reports, route urgent work to its own queue and run one command in each process.

```sh
pnpm payload jobs:run --queue default --limit 1 --cron '* * * * * *'
pnpm payload jobs:run --queue urgent --limit 1 --cron '* * * * * *'
```

Check your adapter’s concurrent claim behavior, job idempotency, database connection budget, queue names and schedules before adding a runner. Stop the original reader from taking urgent jobs if you need a dedicated slot. Keep a consumer for every queue. For rollback, drain active work and restore the previous reader with coverage for both queues.

These measurements use controlled arrivals, one CLI version and a synthetic asynchronous task. They do not predict production latency, test a two-minute network call or establish the cause of any particular incident. A CPU-heavy handler needs a different check. [Compare an inline calculation with a worker thread](../../queue-bridge/README.md) before adding capacity.
