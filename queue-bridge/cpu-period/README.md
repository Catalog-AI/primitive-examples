# Why is a Node timer still late after moving work to a thread?

A worker thread gives the calculation its own JavaScript event loop. The parent and worker can still spend the **same CPU allowance**. If the container uses that allowance early in a scheduling period, a timer on the parent can run late even while the parent has little work of its own.

In one local comparison with half a CPU and one worker thread, **172 of 960 callbacks** ran over 20 ms late. With the same CPU allowance divided into shorter periods, **zero of 960** crossed that threshold. The second batch configuration took about 300 ms longer to finish. Both hit the CPU limit in nearly every active period.

For a real Redis queue, [compare the timer with the BullMQ lock at the write](#did-bullmq-actually-lose-the-lock).

## Check your worker first

1. Identify the process responsible for the timer. For a BullMQ renewal, start with the worker that took the job. A replacement can report the stall.
2. Measure the deadline you care about. On the same container, compare two snapshots of [`cpu.stat` and `cpu.max`](https://docs.kernel.org/admin-guide/cgroup-v2.html#cpu) across the burst. Read the files at the process’s cgroup, which can differ from the mount root.
3. If the change in `nr_throttled` is large relative to the change in `nr_periods`, compare one active calculation with your current concurrency. Measure how long the queue takes to drain, too. If the counters barely move, check synchronous work, runtime pauses, host contention and Redis timing.

The counters cover the group. They cannot identify a delayed callback or its cause. `throttled_usec` can accumulate across CPUs. A value like `50000 100000` in `cpu.max` means up to 50 ms of CPU time per 100 ms period across the group. `max` means no limit at that level. A parent group can still impose a limit.

## Reproduce locally

Use Node 24.20 or newer and a local Linux Docker engine with cgroup v2 and CPU quotas. From the examples repository root, run the following commands. The first downloads a pinned Node image. The second fetches [worker-delay 0.1.2](https://github.com/primitivesystemsdev/worker-delay/blob/caaf458b3f3e2c72efb1a0405a23879912c9040c/index.mjs) from GitHub and checks its SHA-256 before use.

```sh
docker pull node:24.20.0-bookworm-slim@sha256:ba849c60be29959425b8734d57b8b4b7d56f98edd9504c9af091d5281095a71e
node queue-bridge/cpu-period/run.mjs
```

The default runs eight cases once and prints one JSON line per case. For eight rotations, add `all`. Allow several minutes. To run without fetching the monitor, supply the path to a local copy of that exact file after `once` or `all`.

```sh
node queue-bridge/cpu-period/run.mjs all ../worker-delay/index.mjs > timings.ndjson
```

The [launcher](run.mjs) stages four public source files in a temporary directory. Each case runs alone in a fresh, read-only container with networking disabled and 384 MiB of memory. No Redis, cloud account, project credentials or customer data are involved. The [probe](probe.mjs) checks the actual CPU quota and period inside the container. An engine that ignores those settings cannot produce a valid comparison.

## What happened under load?

One Linux arm64 Docker environment, Node 24.20.0, December 21, 2026. Other work ran on the host. Each configuration occupied each position in the order once. These are medians of eight runs. The range is the lowest and highest per-run p95. Late counts and CPU periods are totals across the eight runs.

| Work | CPU limit | Period | Batch, ms | Callback p95, ms (range) | Over 20 ms / 960 | Over 100 ms / 960 | Throttled periods / periods |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Idle | 0.5 | 100 ms | — | 4.0 (3.4–4.8) | 2 | 0 | 0 / 167 |
| Inline | 0.5 | 100 ms | 7,537 | 1,292.6 (1,227.5–1,335.1) | 943 | 866 | 601 / 607 |
| One thread | 0.5 | 100 ms | 7,494 | 45.7 (40.8–47.9) | 172 | 0 | 595 / 599 |
| Two threads | 0.5 | 100 ms | 9,245 | 30.6 (14.5–47.8) | 81 | 0 | 737 / 743 |
| One thread | 0.5 | 10 ms | 7,795 | 4.3 (3.0–5.1) | 0 | 0 | 6,237 / 6,241 |
| Two threads | 0.5 | 10 ms | 8,204 | 4.7 (4.1–10.9) | 7 | 0 | 6,552 / 6,553 |
| One thread | 1 | 100 ms | 3,494 | 2.1 (1.4–5.1) | 4 | 0 | 100 / 281 |
| Two threads | 1 | 100 ms | 3,642 | 10.3 (4.3–24.5) | 31 | 0 | 287 / 292 |

The [allocation](../jobs/allocation.mjs) processes twelve [synthetic plans](../sim/synthetic.mjs), seeds 20 through 31. Each plan has 500 SKUs, twelve weeks, eight warehouses and a cap of 17,000 refinement passes. The inline case yields between plans. The threaded cases reuse one or two warmed threads. They exchange indexes and digests with the parent. This isolates scheduling from queue and payload transfer costs.

All 672 results matched their separately computed reference digests. That checks agreement across execution modes using the same algorithm. Each run registered 120 deadlines in advance, 17 ms apart, so long gaps still count. Each non-idle batch spanned the entire 2.04 seconds of deadlines. If a faster machine prints `underLoad: false` for a loaded case, some deadlines may fall after the batch. The per-run p95 is the 114th sorted delay. The independent monitor’s `probeMaxMs` and the CPU counters span the full observation, which lasts until both the batch and all timers finish.

A separate run of the full command also matched all 672 results. For one thread on half a CPU, 202 of 960 callbacks ran over 20 ms late with 100 ms periods. None did with 10 ms periods. Median batch times were 7,516 ms and 8,049 ms. The counts can vary even when the workload stays fixed.

## Did BullMQ actually lose the lock?

**Check Redis separately from the timer.** With a quarter of a CPU the synchronous handler delayed its worst callback by 27.8, 29.2 and 30.6 seconds on three synthetic plans. The first two still held the lock at the write, with 2,202 and 811 milliseconds left. The third had already lost it. A threshold warning alone cannot tell you which job will run twice.

These runs used one BullMQ 6.7.16 worker, a 30-second lock, a 15-second renewal setting, 30-second stall checks and concurrency one. We checked the actual worker options. Each job allocated stock across 1,000 items, 31 weeks and 12 warehouses. Refinement stopped on convergence or at 17,000 passes per week. The [worker](locks/measure.mjs) ran the calculation directly, yielded to Node after each week with `setImmediate`, or started a [new thread](locks/compute.mjs) for that job.

| CPU allowance | Handler | Median worst timer delay | Median time to save | Median time to complete | Locks missing at write |
| ---: | --- | ---: | ---: | ---: | ---: |
| 50% | Direct | 11,673 ms | 11.7 s | 11.7 s | 0/3 |
| 50% | Yield | 1,605 ms | 12.1 s | 12.1 s | 0/3 |
| 50% | Thread | 59 ms | 11.5 s | 11.6 s | 0/3 |
| 25% | Direct | 29,178 ms | 29.2 s | 29.2 s | 1/3 |
| 25% | Yield | 4,156 ms | 31.5 s | 31.5 s | 0/3 |
| 25% | Thread | 100 ms | 29.6 s | 29.7 s | 0/3 |
| 15% | Direct | 76,381 ms | 76.7 s | 107.4 s | 3/3 |
| 15% | Yield | 11,484 ms | 76.2 s | 76.4 s | 0/3 |
| 15% | Thread | 301 ms | 77.0 s | 77.2 s | 0/3 |

Times to save and complete start just before enqueue. `worker-delay` sampled the worker’s event loop every 20 ms. A second [observer](locks/observer.mjs) on the same CPU quota checked the active list and lock roughly every 250 ms. It sometimes went 623 ms between samples. We also read the lock TTL and saved the output in one Redis transaction. In all four missing-lock cases, the observer saw an active job without a lock, Redis returned `-2` at the write, and BullMQ reported a failed renewal and a stall.

**The output existed before the queue finished.** On the next delivery, the handler read the saved bytes for that immutable input. Each of the 27 jobs computed and saved once, including four that started twice. In those four, completion took another 30.2–30.7 seconds after the write. A different worker or check schedule can change that gap.

This deliberately lets a worker save a synthetic result after losing its lock. Redis holds a temporary receipt for one immutable operation with `SET NX`. It disappears with the container. In a real application, [protect the current revision and authorize publication](../RECOVERY.md) separately. Two deliveries can overlap. A worker that lost ownership must never overwrite current state or repeat an email, charge or other external effect.

Choose the smallest change that meets your deadlines. Yielding kept renewals running here, even on jobs longer than a minute. One week could still block urgent work for several seconds. A thread cut that pause, but a busy worker with one slot can still delay the next job. Test queue wait and renewal separately.

### Run the lock comparison

Use the Node image from the [timer comparison](#reproduce-locally), npm and a local Docker engine with a Unix socket. Run from the repository root.

```sh
docker pull redis:7.4-alpine@sha256:7f7d30b7fdd09467bac58198a1f166dd69789d348d4fe859cccb20e0cf287fbe
node queue-bridge/cpu-period/locks/run.mjs
```

The [launcher](locks/run.mjs) downloads the pinned monitor, checks its digest and installs locked dependencies in a temporary folder with install scripts disabled. Each case runs in a fresh container pair sharing only private loopback, without a published port. It never connects to your Redis. A case that takes more than 170 seconds in Node can time out.

Allow several minutes for the three handlers at 15% of a CPU. Append `all` for 27 cases, about 22 minutes on this machine. We used Linux arm64 Docker, Node 24.20.0, Redis 7.4.12 and 100 ms CPU periods. Each seed (22, 23, 24) ran all nine combinations, rotating the order by four positions. The launcher compares each result with the SHA-256 of a separate unqueued run. Expect different timing on other machines. One JSON line per case includes time to first write, completion, lock TTL, start count and digest. Three samples per cell are too few to predict a production stall rate.

## What to change

Try one thread first. All threaded cases stayed below 100 ms of callback lateness here. A stricter deadline changed which settings worked. Only the one-thread, 10 ms period case kept every loaded callback within 20 ms in the first comparison, and even the idle control occasionally crossed 20 ms. Keep measuring under representative traffic.

The shorter [Docker CPU period](https://docs.docker.com/engine/containers/resource_constraints/#configure-the-default-cfs-scheduler) is an experimental control. A managed platform may expose only the CPU limit. Check headroom, concurrent work and a separate CPU allocation before changing production settings. This trial measures local timers. For actual job recovery, use the [queue interruption test](../README.md#exercise-real-queue-recovery).
