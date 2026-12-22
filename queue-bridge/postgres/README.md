# Keep PostgreSQL as the queue

Should a worker keep its database transaction open while allocating warehouse capacity? This comparison runs the [same calculation](../jobs/allocation.mjs) in two workers on PostgreSQL 17. It needs no Redis, account, application data or hosted execution service.

## Run the comparison

Use a local Docker engine, a recent Docker Compose release and a POSIX shell. From this directory run

```sh
./run.sh
```

The initial build fetches the pinned images and lockfile dependencies. The disposable project publishes no ports. Its internal network contains PostgreSQL and one comparison container, each capped at one CPU. The script creates temporary credentials and removes its own containers, images, network and database volume on exit. It prints JSON and exits nonzero on a failed assertion.

## What happened here

One local run with Node 24.20.0, pg 8.23.1 and PostgreSQL 17.12 used 12 weeks, 500 SKUs, eight warehouses, a cap of 17,000 refinement passes and seed 10. Both workers stop after a complete cycle of offsets without an improvement. The complete reports matched.

| Measurement | Transaction and inline CPU | Lease and worker thread |
| --- | ---: | ---: |
| Pick up one ready job through publication and release | 288 ms | 342 ms |
| Largest excess delay on a 50 ms JavaScript timer | 230 ms | 10 ms |
| Database work | 287 ms transaction age just before commit | 5 ms claim, 2 ms save, 8 ms publication |

The thread kept the queue event loop responsive. The thread added 54 ms to total elapsed time. Before the [early exit](../RESULTS.md), the same two paths took 3,684 and 3,652 ms, with timer delays of 3,624 and 10 ms. PostgreSQL measured the age of the long transaction. The three shorter times are client elapsed times including round trips. Wall time excludes fixture setup, enqueue and reading the published report for comparison.

For the interrupted run we used eight weeks, 300 SKUs, eight warehouses, a cap of 4,000 passes and seed 1. The parent killed each child with SIGKILL after it signalled its checkpoint.

| Failure point | What a replacement found | Recovery from observed process exit |
| --- | --- | ---: |
| After INSERT, before COMMIT | No report or saved result. PostgreSQL rolled back. Recompute took 84 ms. | 85 ms |
| After saving the result, before publishing | Saved result, no report. Polling for lease expiry took 3,874 ms. Publication resumed in 16 ms with computation disabled. | 3,895 ms |

**Recomputing was faster for this small job.** The lease protected a saved result but delayed takeover. The recovery totals include the harness checks and polling. The interrupted test shortens the lease to four seconds. Death during computation still requires a fresh calculation.

## Can an older worker still publish?

A live lease says which worker owns a job. The source row says which revision a customer should see. The [late revision case](compare.mjs) uses both checks.

1. The first thread finishes a plan with demand of 21,757 units. The worker saves the output and pauses outside its transaction.
2. An edit increases demand by 100 units and advances the revision. A second worker publishes the complete plan for 21,857 units.
3. PostgreSQL verifies the first lease is still live. When the older worker resumes, the [publication transaction](../src/stores/postgres.mjs) checks the current source. Revision 1 becomes `superseded`. Only the revision 2 report exists and every field matches the new calculation.

If an older report was already published before an edit, keep it as history. Read the current report by joining tenant, plan **and source revision**. Show a pending state until it exists. The exercise separates edit and enqueue to control timing. Use a single transaction if both must commit together.

Using Graphile Worker? [Run the same ordering with a shared job key](../../examples/graphile-report/README.md). That example shows both the incorrect write and a one-predicate repair.

## Why does the worker keep taking the same job?

`SKIP LOCKED` skips locks held by another transaction. When a worker rolls back, its own lock disappears. The next poll can pick the same bad row again.

The [two-tenant test](compare.mjs) simulates a broken import. The normal enqueue path rejects an empty requester. An imported row can still contain one. Each worker polls four times.

| Poll | What the worker finds | What survives the commit |
| --- | --- | --- |
| 1 | Missing requester on a local job | Blocked with `invalid_queue_entry`, no delivery counted |
| 2 | Missing requester and an earlier submission attempt | Pending with `ready_at = 'infinity'`, submission count preserved |
| 3 | Another tenant's valid job for the same plan and revision | One report matching that tenant's source |
| 4 | No eligible work | No further writes |

Review both blocked entries and pending rows held at infinity. A `reconcile` response means the local poller found signs of remote work or an existing report. Check the original receipt and publication before deciding whether to resume. Do not reset the key or erase earlier attempts. This example assumes a single queue owner. Other writers must respect the same holds. Database errors still propagate to the poller.

If the worker hangs while saving a receipt, [try the two-connection foreign key test](FOREIGN-KEY.md). It reproduces a lock timeout even though the poll uses `SKIP LOCKED`.

## Adapt the smallest useful part

[worker.mjs](worker.mjs) uses the existing [schema](../schema.sql), [PostgreSQL store](../src/stores/postgres.mjs) and [thread executor](../src/executors.mjs). In a fresh schema apply the base SQL and then `queueSchema`. These are example tables. Use a migration for an existing application.

- **Enqueue.** Derive tenant and actor from authenticated state. Pass `enqueue(pool, { tenantId, actorId, planId, sourceVersion })` a trusted immutable revision. The operation row contains the canonical snapshot and is itself the queue entry. Change the source version atomically on every edit and never reuse it.
- **Simple worker.** Call `simple(pool)` once per poll. It locks one ready row with `FOR UPDATE SKIP LOCKED`, calculates inline and commits the report and operation state together. This can suffice for short work with cheap retries. A rolled-back transaction cannot record its own failed attempt.
- **Leased worker.** Call `leased(pool)` instead. A short claim increments the delivery count and replaces an expired lease. A bounded thread calculates outside the transaction. The store saves a validated result and verifies the lease token, expiry, membership, source revision, input and saved output before publication. The unique report key covers tenant, plan and revision. Queue and publication use the same ownership token.
- **Operate.** Both calls return null if nothing is ready. Poll with bounded concurrency and idle backoff. Handle transient exceptions and inspect blocked rows. The leased path spaces claim eligibility by 250 ms times the delivery number from claim time. After three deliveries, a further poll blocks the unresolved operation. The normal thread timeout is 45 seconds with a fixed 60-second lease. Leave margin for saving, lock waits and publication. There is no lease renewal.
- **Roll back.** Stop admitting new work to the leased poller. Drain or reconcile outstanding claims. Route fresh revisions to the original worker and keep the saved operations. Resume the leased path only after checking output, ownership and retry handling. The harness exercises this switch with two new revisions.

[compare.mjs](compare.mjs) uses separate schemas for identical inputs. It checks duplicate enqueue, a locked first row with a second ready job, stale lease rejection, superseded source, revoked membership, and full output equality after both failures. It does not measure production throughput, network partitions, database failover, cost or remote execution. A report row proves publication in this database only. Any downstream effect needs its own durable evidence.
