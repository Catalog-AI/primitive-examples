# Does the calculation need another service?

**Keep this example on a worker thread.** First remove unnecessary work. Even after that change, three simultaneous inline plans delayed an unrelated notice by 843 ms. One thread per plan cut that delay to 6 ms. Moving the calculation to a separate local container also protected notices but took longer and kept every existing service.

The thread in this comparison starts fresh for each job. BullMQ can also reuse a worker. [Measure the first job after a pause](pools/README.md) and see which work repeats when a deployment interrupts it.

If a thread helps locally but timers still run late in a container, [compare CPU limits and scheduling periods](cpu-period/README.md). The thread and queue can exhaust the same allowance.

## Reproduce it

From `queue-bridge/` use Node 24.20.0. These comparisons need no credentials, packages or network.

```sh
node compare.mjs --demo
```

This repeats the first calculation from `node demo.mjs` with the same operation key, seed 1, 550 SKUs, eight warehouses and 18 weeks. Both fresh processes use early exit. Before showing times, the comparison checks the input and complete report against hashes recorded from the original demo. A match confirms replay consistency. Check business correctness separately. The timer excludes process launch, fixture generation and the recovery simulation.

For a different question, run `node compare.mjs` to compare full rounds with early exit on a smaller 300-SKU plan. Use `node compare.mjs --standard` for three 500-SKU plans with seeds 10, 20 and 30. Allow several minutes. Both commands check the input and complete result hashes across four fresh processes per seed.

The full version tries the specified number of rounds. The early exit stops after a complete rotation of offsets without a successful swap. With the same warehouse loads and allocation, repeating that sequence cannot change the result. Stopping after a single quiet round could miss a later improvement.

Primitive runs the worker with V8's just-in-time compiler disabled. Compare ordinary Node with `node --jitless` to see how sensitive your own **trusted local** code is to this difference. The flag alone offers no sandbox and says nothing about the target CPU, queue delay, network, isolation or startup. Leave production isolation in place.

Run the queue comparison from `queue-bridge/` in a standalone checkout with npm 11 and a local Docker engine. If npm selects a parent workspace, stop and move the example outside that workspace. The test creates disposable PostgreSQL and Redis instances and uses loopback ports. It ignores application database and Redis URLs.

```sh
test -f ./integration/compare.mjs &&
test -f ./package-lock.json &&
test "$(npm prefix)" = "$(pwd -P)" &&
npm ci --ignore-scripts &&
docker pull postgres:17-alpine &&
docker pull redis:7.4-alpine &&
node integration/compare.mjs
```

The default test covers inline and threaded work. A separate thread produces a notice every 100 ms. One BullMQ worker processes both plans and notices at concurrency four. A generous 120-second lock isolates latency from stalls. Each notice measures time from enqueue request to handler entry using the same machine clock. The benchmark includes a short lead-in and drain for notices. Plan timing runs from the application request to the last observed queue completion including PostgreSQL publication. Each run requires a single persisted report per request, equal to the complete inline calculation. That comparison happens outside the timed section.

The optional third path is for maintainers with a local Primitive Docker fixture. First deploy `jobs/plan-allocation.ts` to a disposable development project. Supply that fixture's scoped `JOBS_API_KEY`, `JOBS_PROJECT_ID`, `JOBS_VERSION_ID` and `JOBS_API_URL=http://127.0.0.1:4310` privately, then run `node integration/compare.mjs --sandbox-local`. It checks the local backend and active version, submits six synthetic calculations and consumes local test allowance. The comparison disables the bridge's duplicate calculation while timing and checks each report afterward. This path has no production target.

**Polling can change both deadlines.** The local Docker test checks status up to eight times per delivery, with 500 ms between checks and 500 ms before a retry. The [starter](RECOVERY.md) checks once per delivery and retries after ten seconds. BullMQ keeps a slot occupied between checks in one delivery. The three-plan comparison left a fourth slot available for notices.

For example, suppose one shared slot starts a plan at 0 ms, a notice arrives at 100 ms and the result becomes available at 4,100 ms. Assume instantaneous requests and processing, exact timers and no other work. The test worker checks at 0 through 3,500 ms, frees the slot for the notice, then checks again at 4,000 and 4,500 ms. The notice waited 3,400 ms. The starter frees the slot immediately, so the notice can start on arrival, but the worker sees the result at 10,000 ms. This is a timing example. Test your actual polling policy with all plan slots busy before relying on either deadline.

## Can a worker keep its lock and still delay other jobs?

Yes. In a local three-plan burst the slowest notice waited 800 ms while the worker reported zero stalls. The same calculation in a thread cut that wait to 8 ms. The 120-second lock was far too long to make stalls a useful measure of responsiveness here.

After the setup above, try the optional [worker-delay monitor](https://github.com/primitivesystemsdev/worker-delay). Use this disposable checkout with npm 11. The archive comes from the GitHub release used in the comparison. Skip this step if your project disallows remote archives.

```sh
test -f ./integration/compare.mjs &&
test -f ./package-lock.json &&
test "$(npm prefix)" = "$(pwd -P)" &&
npm install --ignore-scripts --no-save https://github.com/primitivesystemsdev/worker-delay/releases/download/v0.1.0/primitivesystemsdev-worker-delay-0.1.0.tgz &&
WORKER_DELAY=1 node integration/compare.mjs &&
node integration/compare.mjs
```

The first command that runs the comparison adds a `probe` object to each line. The second repeats the workload without instrumentation. Repeat [the standalone test setup](README.md#install-the-test-dependencies) to remove the optional package.

| Work in one BullMQ process | Longest timer delay, ms | Slowest notice with monitor, ms | Slowest notice without monitor, ms |
| --- | ---: | ---: | ---: |
| One inline plan, three trials | 219.5–229.7 | 169–172 | 177–187 |
| One threaded plan, three trials | 2.4–5 | 6–8 | 6–10 |
| Three inline plans, one trial | 482.4 | 800 | 828 |
| Three threaded plans, one trial | 4.5 | 8 | 9 |

This separate run on December 21, 2026 used Node 24.20, BullMQ 6.7.16, worker-delay 0.1.0, PostgreSQL 17 and Redis 7.4. All 24 saved reports matched. Every monitored interval was shorter than one renewal period. No stall or renewal failure was observed. These timings cannot estimate how often a worker will lose a lock or how much overhead the monitor adds.

A notice can wait through several pauses. A timer measures one late callback. Check both. Stop the monitor **before** recomputing the reference result in the test process. In a separate check, leaving that synchronous verification in the sample flagged a pause over 100 ms in all eight threaded intervals. With verification outside the sample, none of those intervals crossed 100 ms.

## One local run on December 21, 2026 UTC

Node 24.20.0 on macOS arm64, BullMQ 6.7.16, disposable PostgreSQL 17 and Redis 7.4. Docker had eight CPUs available. Other work was running. Each single run had 500 SKUs, eight warehouses, 12 weeks and at most 17,000 refinement rounds per week. The three seeds were 10, 20 and 30, with mode order rotated. The burst was one set of three plans with seeds 40, 41 and 42. All 18 reports passed.

| Path after early exit | Single report times in ms | Worst single-run notice in ms | Three together in ms | Worst burst notice in ms |
| --- | ---: | ---: | ---: | ---: |
| Inline | 266, 269, 255 | 177 | 1,238 | 843 |
| Worker thread | 288, 293, 282 | 6 | 589 | 6 |
| Primitive local Docker | 4,305, 4,791, 4,175 | 10 | 9,458 | 13 |

Single report medians were 266, 288 and 4,305 ms. In an earlier instrumented run before the early exit they were 3,760, 3,540 and 56,419 ms. A separate host-only check on the same three seeds measured 3,524 ms median for the original calculation and 221 ms after the early exit. With JIT disabled the medians were 55,505 and 3,365 ms. This is a small synthetic case with deliberately redundant work. Do not extrapolate the multiplier to another algorithm.

## Should notices have their own queue?

**Reserve a slot when a fast job needs to start during a backlog.** The main event loop can handle other work while a thread calculates. An active plan still holds a BullMQ slot while its processor awaits the thread. Priority changes who gets the next free slot. It cannot interrupt a running calculation.

All four configurations use one local Redis and one local PostgreSQL. The total concurrency limit is four. The names in parentheses match the recorded data.

- **Shared** (`thread`) runs up to four plans or notices in one worker. Each plan starts a thread.
- **Priority** (`priority`) uses the same worker with [explicit priorities](https://docs.bullmq.io/guide/jobs/prioritized) on both job types. Notices get 1 and plans get 10.
- **Reserved** (`reserved`) uses two queues and two BullMQ workers in one process. Three slots launch plan threads. One takes notices.
- **Processes** (`dedicated`) keeps the same split and replaces the plan threads with three [Node processes](integration/dedicated.mjs), each running a single plan inline at a time.

### Which BullMQ setups met both deadlines?

Replay [32 recorded trials](measurements/notice-latency.ndjson) with Node 24.20+ on the 24.x line. The [local script](deadlines.mjs) needs no packages, Docker or network. From `queue-bridge/`, set two limits in milliseconds. The first is the longest a notice can wait for its handler to start. The second is the time to finish all nine warehouse plans after the workers are ready.

```sh
node deadlines.mjs 100 1500
node deadlines.mjs 250 1200
```

Each run scores the same four nine-plan bursts (repeats 5–8). A burst counts toward `metBoth` only if **every** notice starts on time and the last plan finishes on time. Equality counts. `lateNotice` and `lateBatch` list the repeat numbers that missed each limit. A burst can miss both.

| Notice and batch limits | Shared threads | Priority | Reserved slot | Separate processes |
| --- | ---: | ---: | ---: | ---: |
| 100 ms and 1,500 ms | 0/4 | 0/4 | 3/4 | 4/4 |
| 250 ms and 1,200 ms | 0/4 | 2/4 | 1/4 | 1/4 |

In the second row, priority missed the notice limit on repeat 6 and the batch limit on repeat 7. Reserving a slot kept every notice on time but slowed the plans enough to miss three batch deadlines. These are observations on one machine. The process setup cost is outside the batch timer.

### Did the ranking hold on a second run?

We repeated the same workload on the same machine [in a fresh checkout](https://github.com/primitivesystemsdev/examples/tree/98fde97b72b7c7426cdc314f64a1be7c7f9e9eb7/queue-bridge) on December 21, 2026 UTC. All 168 plans matched the reference calculation in each run. Timing varied enough to change the decision. Use Node 24.20+ from `queue-bridge/` to score the [second recording](measurements/notice-latency-repeat.ndjson) without installing anything.

```sh
node deadlines.mjs 100 1500 --stdin < measurements/notice-latency-repeat.ndjson
node deadlines.mjs 250 1200 --stdin < measurements/notice-latency-repeat.ndjson
```

| Notice and batch limits | Shared threads | Priority | Reserved slot | Separate processes |
| --- | ---: | ---: | ---: | ---: |
| 100 ms and 1,500 ms | 0/4 | 0/4 | 4/4 | 4/4 |
| 250 ms and 1,200 ms | 0/4 | 2/4 | 2/4 | 3/4 |

At 250 ms and 1,200 ms, separate processes went from one passing burst to three. For example, in repeat 5 the batch went from 1,251 ms to 1,041 ms. Priority met both deadlines twice in each recording, though it missed different notice deadlines. The most consistent result was narrower. With a 100 ms notice limit, both split queues kept every notice on time in both recordings. Neither shared configuration did so in any nine-plan burst. Recheck this with your own job sizes and available CPUs before reserving capacity.

### Would a change help my own worker?

Compare your current setup with one repair on the same peak. Choose the deadlines and number of repeats up front. With Node 24.20+ on 24.x, run this synthetic example from `queue-bridge/` offline. No setup is required.

```sh
node deadlines.mjs 100 1500 --pairs 3 <<'CSV'
repeat,plans,currentNotices,currentNoticeMs,currentBatchMs,candidateNotices,candidateNoticeMs,candidateBatchMs,verified
1,4,12,100,1500,12,40,1501,true
2,4,12,105,1420,12,45,1430,true
3,4,12,80,1420,12,50,1470,true
CSV
```

Both paths met both limits in two of the three bursts. The candidate reduced the worst notice delay in each pair. It missed the batch deadline by 1 ms on repeat 1 (`currentOnly`) and fixed the late notice on repeat 2 (`candidateOnly`). If every burst must pass, **neither setup qualifies**.

For your own [paired trial](../worker-pilot/CHECKLIST.md), repeat the same number of plans at least three times. Use the same frozen inputs, CPU budget and notice cadence within each pair. The `unequalNoticeCounts` list flags repeats where the counts differ. A longer batch can receive more notices, giving it more chances to record a long wait. Check how the notices were generated before comparing those repeats. Alternate which setup runs first. Separate cold runs. Record the longest wait from each notice’s enqueue request to handler entry. Time the batch from the first plan request through retrieval of the last verified result, including retries. Use whole milliseconds. Round fractional times up.

Run `node deadlines.mjs 100 1500 --pairs 3 < private.csv` with your limits and planned pair count. Use the exact header above and one row per pair numbered from 1. Each setup needs positive plan and notice counts. Keep the file private, at most 64 KiB and free of identifiers, payloads and logs.

[Check the due reports](RECOVERY.md#why-did-two-completed-jobs-produce-only-one-report) before comparing times. Set `verified` to `true` only if both paths handled every expected notice and produced exactly one correct report per plan against an independent reference. A late, correct report still counts as verified. Keep missing, wrong or duplicate results in the sample with `false`. The tool rejects the comparison if any pair is missing or unverified. It cannot confirm the measurements or predict future performance.

### How do I collect my own BullMQ timings?

To rerun the four example configurations, use a standalone checkout with Node 24.20.0, npm 11 and a local Docker engine. Start in `queue-bridge/` with Bash or Zsh. Setup downloads packages and images. The test creates disposable PostgreSQL and Redis instances. No hosted account is needed.

```sh
set -o pipefail &&
test -f ./integration/compare.mjs &&
test -f ./package-lock.json &&
test "$(npm prefix)" = "$(pwd -P)" &&
npm ci --ignore-scripts &&
docker pull postgres:17-alpine &&
docker pull redis:7.4-alpine &&
unset WORKER_DELAY &&
node integration/compare.mjs --compare-queues | node deadlines.mjs 100 1500 --stdin
```

Check that the whole pipeline succeeds before using the report. Supply the complete output of one successful comparison. The script checks for all 32 distinct mode and repeat pairs and a matching result in each. It cannot authenticate a capture or detect rows mixed from different machines.

### Four bursts of nine plans

The [trial summaries](measurements/notice-latency.ndjson) are in execution order. Rows with the same repeat use matching dimensions and demand seeds. Each queue has its own plan IDs and operation keys. Each configuration ran once in each position across repeats 5–8. The order was cyclic, so the preceding run may still affect the next one. The table shows those four bursts in repeat order. Times are milliseconds.

| Configuration | Slowest notice in each burst | Notices over 100 ms / all notices | Time until all nine plans finished |
| --- | --- | ---: | --- |
| Shared | 562, 736, 801, 588 | 24 / 55 | 1,038, 968, 1,181, 919 |
| Priority | 238, 299, 221, 220 | 13 / 61 | 914, 1,157, 1,669, 918 |
| Reserved | 14, 8, 11, 7 | 0 / 68 | 1,227, 1,325, 1,738, 1,047 |
| Processes | 6, 7, 5, 4 | 0 / 62 | 1,251, 1,325, 1,271, 967 |

The reserved worker delayed the last plan by 128–557 ms compared with the shared worker in these four bursts. With only three plans (repeat 4), every notice handler started in 10 ms or less. Reproduce your own peak and measure both deadlines before changing the layout.

### What the clock includes

On December 21, 2026 UTC we ran Node 24.20.0 on macOS arm64 with BullMQ 6.7.16, PostgreSQL 17 and Redis 7.4. The [sender](integration/notices.mjs) uses a separate thread and requests a notice every 100 ms. We time from just before adding a notice until its handler starts. That includes the client, Redis and dispatch. A busy host could also delay the sender before it takes the timestamp. There is no email provider in this test.

Each sample starts the sender 225 ms before the plans and asks it to stop 210 ms after the last plan. Slower batches get more observations. The 100 ms cutoff is the sender interval. These counts include quiet time and cannot predict a production percentile. Plan time includes requesting versioned work through the app, database work and waiting for completion. The [comparison](integration/compare.mjs) checks one stored report per operation against a fresh calculation after timing ends. All 168 reports matched across 32 trials including single plans and three-plan bursts.

Every trial starts fresh workers. The plan timers exclude worker setup. In the nine-plan runs, three separate processes added startup work before the first request. Setup took 187–199 ms including a database connection for each child. Their combined idle RSS of 248–249 MiB counts shared pages more than once. The thread configurations started their threads on demand during timed work. The benchmark holds BullMQ slots constant. It does not equalize database pools, memory or CPU scheduling.

For an existing app, start a second consumer before routing new notices to it. Leave the old consumer running until waiting, delayed and retried jobs finish. To roll back, send new notices to the original queue and drain the new one. Reconcile uncertain deliveries with the destination before replaying. Keep the existing queue for both classes when that already meets the deadlines.

### Would longer plans meet the batch deadline?

Measure short notice delays on the queue. For plans lasting at least one second, open the [batch calculator](https://primitivesystems.dev/tools/job-deadline). Choose **Save offline copy** and try your own numbers in the downloaded file. Count only slots available for plans.

For example, suppose nine plans arrive together, each takes seven minutes in either environment and the batch is due in an hour. Three available local slots could finish in 21 minutes. One empty Primitive project runs one at a time and needs at least 63 minutes. Keep the local worker if it meets both deadlines in practice. These are hypothetical durations.

Check [runtime limits](https://primitivesystems.dev/limits) and [pricing](https://primitivesystems.dev/pricing) before deploying. If a constraint is unclear, [ask a general question](https://primitivesystems.dev/support). Leave out code, inputs, logs and identifiers.

Use the [offline monthly worksheet](../worker-pilot/README.md) to count failed launches and missing results. Only subtract a worker expense when the bill actually disappears.

## What this costs

| Option | What changes | What the team still operates |
| --- | --- | --- |
| Inline | No new execution target. A long calculation can make other jobs wait. | Worker, database, Redis, safe retries and report access |
| Thread | Add the thread entry, concurrency bound and timeout. A process exit can interrupt unfinished work. | The same services, with enough host CPU and memory for all active threads |
| Separate worker deployment | Give a dedicated queue its own process and resource budget. The [local split](#should-notices-have-their-own-queue) measures processes on one host. Cross-host deployment is unmeasured. | Additional deployment, drain policy and scaling |
| Primitive | Add the job bundle, a scoped server credential, result polling, version checks, cost controls and a recovery record. | Existing queue and database, authentication, snapshot selection, validation and publication |

The local service admitted three simultaneous runs. Managed capacity currently allows one per project with a separate shared limit. The local burst cannot predict managed throughput. Check [limits](https://primitivesystems.dev/limits) and measure with representative input before relying on a deadline.

At [published pricing](https://primitivesystems.dev/pricing), each launched attempt costs at least $0.006 at $0.0001 per second with a 60-second floor. Six successes at the floor would consume $0.036 of credit. One extra failed launch at the floor would bring that to $0.042, or $0.007 per delivered report. A job with the included 600-second limit and two attempts reserves $0.132. Unused reservation is released on settlement. These are projections for the local comparison. The separate hosted check below consumed welcome credit.

Compare the extra cost against capacity you can actually remove and the value of recovering a long run after your worker disappears. Track engineering hours separately. A spare thread may cost nothing incrementally. A thread on a saturated one-core host cannot create a second CPU. Test the busiest period and a worker restart before deciding.

## Recovery check

In a separate loopback experiment the signed CLI deployed the job, the published SDK submitted it and a test deliberately discarded the first successful response. Two identical requests yielded one queue job. Reusing the original key recovered the same run ID, one execution and one matching report. A changed request under that key returned HTTP 409. After activating a new job version, resubmitting the original input and key returned the old receipt without another debit. The operation was synthetic. A worker restart still requires the durable state in the [recovery guide](RECOVERY.md). A receipt cannot prove an unrelated external side effect.

## One hosted recovery

On December 21, 2026 UTC we ran **one** synthetic plan in a fresh Primitive development project. We used seed 40 and the same dimensions and pass cap as the local burst. The SDK and CLI were 0.2.0. PostgreSQL, Redis and BullMQ ran locally with the example bridge. This was a recovery drill with a single input, so it cannot measure hosted throughput or predict tail latency.

Two requests from the same actor shared one queue entry. Our test adapter received a successful submission, activated a second version that changed only the first progress message and withheld the first reply from the bridge. BullMQ retried. The same input and key returned the original run ID and version. A later delivery resumed polling by ID. The service recorded one attempt. A changed input under that key returned HTTP 409. We restored the original version.

| Interval | Seconds |
| --- | ---: |
| Receipt creation to scheduling | 0.121 |
| Scheduling to launch request | 0.016 |
| Launch request to worker connection | 37.236 |
| Worker connection to recorded execution start | 0.180 |
| Recorded execution | 7.417 |
| Recorded execution end to terminal status | 23.805 |
| Receipt creation to terminal status | 68.776 |
| Application request to observed queue completion | 70.042 |

The three intervals from scheduling to execution add up to 37.432 seconds. The longest includes provisioning and waiting for a verified connection. A [status read](HOSTED.md#read-the-time-and-charge-for-one-run) cannot separate those two costs. The service recorded millisecond timestamps and a separate execution duration. Rounding accounts for a 1 ms difference. The last row uses the application clock and includes a two-second retry delay, five-second polling intervals, local verification and publication. Do not add those times to the service total. Neither clock measures activation to first verified retrieval by the owner. Time that separately on a fresh operation. Keep the original key and clock through retries. Count a recovered receipt or duplicate delivery only once.

We sent 45,640 bytes of compact JSON. The 10,960-byte result matched the complete local calculation. We checked a single report in PostgreSQL and repeated delivery after switching the local routing rule back to threads. The saved result remained unchanged. The service trace alone could not establish that application write.

One settlement consumed **$0.006 of welcome credit**. The service held 1,320 seconds, charged the 60-second minimum and released 1,260 seconds. That covers one delivered report and excludes the existing queue and the local comparison work. On this workload, setup and completion took much longer than the calculation. Keep the [worker thread](README.md) for short jobs. Use the [synthetic walkthrough](HOSTED.md) to check your own setup before deciding.
