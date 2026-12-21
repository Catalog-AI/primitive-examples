# Does BullMQ keep a worker after the queue goes quiet?

**Yes, in this one-slot test.** A BullMQ file processor reused the same child process across a 1.3 second pause. With `useWorkerThreads`, it reused the same thread. Before adding another pool, measure the first job after an idle period on your own workload.

A [BullMQ operator](https://github.com/taskforcesh/bullmq/issues/3110) asked how to release processes after a burst. This experiment looks at the cost of keeping one execution slot warm. It cannot diagnose a memory leak or predict the footprint of dozens of queues.

## Run the comparison

Use local Docker with a recent Compose v2, a POSIX shell and Node 24.24 for the summary. Start in this directory.

```sh
./run.sh > results.ndjson
node summary.mjs < results.ndjson
```

For the table below, run `./run.sh all > results.ndjson` and repeat the summary command. Allow several minutes. This rotates all five modes through each position in the test order and then runs six separate shutdown cases. The shorter command measures one order and the same shutdown cases.

The controller recomputes and checks each output before saving the timing rows. The saved file omits those outputs. The summary checks the job order and shutdown outcomes, then reports the recorded measurements. It cannot recompute output equality from the saved rows alone.

The build downloads the pinned images and locked npm packages with installation scripts disabled. After building, the containers share a network namespace with only loopback, a temporary Redis password and no published ports. They create their own queues. No account, existing Redis connection, application files or cloud deployment are needed. Run the script from the examples checkout so Docker can copy the [calculation](../jobs/allocation.mjs) and [synthetic input generator](../sim/synthetic.mjs).

## What changed after a pause?

On December 21, 2026 UTC, we tested Linux arm64, Node 24.24.0, BullMQ 6.7.14, Piscina 5.4.0 and Redis 7.4.12. Each application container had a one-CPU quota, 768 MiB and one BullMQ slot. Redis had its own CPU quota. Other work was running on the host.

The table shows medians across five rotations. First and after idle cover one job each, timed from just before enqueue to the local completion event. The range next to the idle median is the smallest to largest of those five observations. Dispatch is the part from the local active event to entering the calculation. Memory is the proportional set size (PSS) in MiB just before submitting that idle job. Four jobs measures a separate warm burst from enqueue to last completion.

| Work | Processor | First, ms | After idle, ms (range) | Dispatch, ms | Memory, MiB | Four jobs, ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Light | Fresh thread | 77.5 | 47.5 (43.7–60.9) | 30.5 | 73.4 | 197.2 |
| Light | BullMQ thread | 89.7 | 5.3 (4.1–8.5) | 0.7 | 79.7 | 13.8 |
| Light | BullMQ child | 94.5 | 6.0 (4.5–7.6) | 0.7 | 87.4 | 13.4 |
| Light | Piscina, keep one | 83.4 | 7.1 (4.9–7.9) | 0.8 | 78.9 | 13.9 |
| Light | Piscina, allow zero | 55.1 | 44.0 (37.3–59.1) | 34.4 | 73.8 | 15.8 |
| Regular | Fresh thread | 363.8 | 320.4 (292.7–385.0) | 29.7 | 77.3 | 1,500.6 |
| Regular | BullMQ thread | 385.6 | 244.1 (230.9–297.6) | 1.1 | 87.2 | 1,191.7 |
| Regular | BullMQ child | 372.4 | 239.6 (234.0–243.6) | 1.2 | 90.7 | 1,181.9 |
| Regular | Piscina, keep one | 364.3 | 240.5 (235.2–267.7) | 1.0 | 85.3 | 1,195.0 |
| Regular | Piscina, allow zero | 383.8 | 331.0 (323.3–347.8) | 37.3 | 79.9 | 1,171.1 |

**The setting matters.** In both [Piscina](https://github.com/piscinajs/piscina#class-piscina) cases, the pool starts on the first job. It has one slot, one task per thread, a queue bound of one and a 600 ms idle timeout. Only `minThreads` changes. Both kept the thread through the short pause in all ten comparisons. With a minimum of zero, the next job after the long pause started on a new thread every time. With a minimum of one, it reused the original every time.

Keeping one thread cost about 5 MiB more idle PSS here. For the regular plan, median elapsed time inside the calculation was 295.9 ms on the replacement thread and 235.0 ms on the warm one. The corresponding thread CPU medians were 251.0 and 232.4 ms. Dispatch time alone cannot explain the difference. Measure application initialization and the calculation itself before choosing an idle policy. Use a bounded pool when first-use latency matters and memory permits it.

## What if a deploy interrupts the job?

The second experiment stops a real queue consumer working on a two-region plan. It runs once per invocation, separately from timing. Both the BullMQ thread and the warm Piscina pool produced these results.

| Stop point | Handler starts | Regions calculated | Reports |
| --- | ---: | ---: | ---: |
| SIGTERM after region one, with time to drain | 1 | 2 | 1 |
| SIGKILL after region one | 2 | 3 | 1 |
| SIGKILL after saving both regions, before queue acknowledgment | 2 | 2 | 1 |

On [graceful shutdown](https://docs.bullmq.io/guide/workers/graceful-shutdown), the new consumer connects while the closing worker still holds the job. The controller waits for a successful lock renewal before letting the original finish. Give the worker time to close before stopping its pool.

The two forced exits rely on [stall recovery](https://docs.bullmq.io/guide/jobs/stalled). The test uses a 1,500 ms lock, a 250 ms stall scan and one permitted stall. There is no manual requeue or ordinary retry. Both forced exits recorded two starts, one stall and only one finished attempt. Counting final attempts alone missed the repeated calculation.

The report and receipt are the same SQLite row, keyed by job ID, fixed calculation version and seed. A saved result lets the replacement skip the calculation. The temporary database survives a process exit on this host only. For a separate host, [check the PostgreSQL recovery example](../RECOVERY.md). A remote side effect still needs its own reconciliation.

## How to read the raw measurements

* [One process per case](compare.mjs) isolates each shape and mode. A process launch, initial imports, Redis setup and final pool shutdown are outside job timing. Fresh threads wait for exit. BullMQ serializes a job for its [sandboxed processor](https://docs.bullmq.io/guide/workers/sandboxed-processors). The other paths send a smaller envelope. Measure the whole adapter before attributing a difference to one cause.
* [Four single requests](fixtures.mjs) use identical seed-20 input and distinct BullMQ job IDs. The requested pauses of 100 and 1,300 ms measured 101–122 and 1,302–1,342 ms. The final burst uses seeds 20–23. A module marker alongside process and thread IDs checks reuse. Raw results include the measured gaps and timings.
* The light plan has 120 SKUs, four weeks, four warehouses and a cap of 40 passes. The regular plan has 500 SKUs, 12 weeks, eight warehouses and a cap of 17,000 passes. Allocation can stop early. All 400 outputs matched both the Redis return and direct computation. This checks the adapters against the same algorithm.
* [Memory samples](memory.mjs) count the consumer and its one direct child when present. Threads share the process. PSS apportions shared pages and excludes Redis and the controller. It can vary as other processes start or stop. Unavailable values appear as `n/a` in the summary. These are snapshots, with no claim about peak memory or long-run growth.
* The consumer CPU counter excludes a separate child process. The thread CPU field covers the calculation alone. A five-millisecond timer can miss short pauses. None of these fields establishes the latency of another job. [Measure that wait separately](../RESULTS.md#should-notices-have-their-own-queue).
