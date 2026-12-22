# Move one CPU-heavy step out of a BullMQ worker

An existing worker allocates warehouse capacity across SKUs. A long synchronous calculation can delay the timer that renews a BullMQ lock. Another worker may then receive the same job.

Before moving the calculation, [check the event loop on the worker that took the job](https://github.com/primitivesystemsdev/worker-delay#install-the-library). A `stalled` event can arrive on a healthy replacement. Compare the timing with worker exits and Redis errors. If the process stayed responsive, a separate thread may change nothing. [Measure notices and timer delays together](RESULTS.md#can-a-worker-keep-its-lock-and-still-delay-other-jobs) with the same local workload.

**Start with a worker thread.** It moves the calculation off the queue event loop without adding a service. Both threads still share the [container’s CPU limit](cpu-period/README.md). Consider Primitive when the calculation must survive a worker restart or the application hosts cannot spare the CPU. Both paths keep BullMQ scheduling, permissions, database reads and final writes in the application. Hosted use requires uploading the calculation code and sending a [snapshot](#boundaries-to-check-before-rollout) that includes warehouse and SKU IDs, capacity, priority and demand. Stay local if those fields cannot leave the app.

| Mode | CPU location | What happens when the worker stops |
| --- | --- | --- |
| `inline` | Queue event loop, the baseline | Unfinished CPU work restarts on redelivery |
| `thread` | One short-lived Node worker thread per active job | Unfinished CPU work restarts on redelivery |
| `hosted` | A deployed Primitive job | Recover the receipt or poll the saved run ID |

After any mode saves a validated result, a replacement worker can finish from PostgreSQL without computing again. The database enforces a single report per tenant, plan and source version. Delivery and execution may occur more than once.

[Compare the three paths](RESULTS.md). On a three-plan burst a worker thread cut the worst notice delay from 843 ms to 6 ms. The thread also beat the local container on report latency. The write-up explains how to reproduce the comparison and which managed limits differ.

When the [same four slots faced nine plans](RESULTS.md#should-notices-have-their-own-queue), a short notice waited up to 801 ms even with worker threads. Giving notices one of those slots cut the worst wait to 14 ms in the same application. The last plan also finished later in all four paired bursts.

For plans lasting at least one second, [compare your available plan slots with one hosted project](https://primitivesystems.dev/tools/job-deadline). Exclude the slot reserved for notices. Check whether the last run can start before it expires. The calculator sends no inputs.

Already using PostgreSQL as a queue? [Compare row locks with a leased worker](postgres/README.md) on one CPU. This version needs no Redis.

## Try the migration

Run these commands in this directory with Node 24.20.0 through 24.x.

```sh
node demo.mjs
node compare.mjs --demo
```

Neither command needs packages or credentials. The demo measures a 100 ms timer alongside the same calculation inline and in a thread, compares the complete reports and prints the JSON byte counts. It then simulates an accepted submission with a lost response, a worker restart, a rollback and duplicate delivery.

`node compare.mjs --demo` replays the first 550-SKU plan once in ordinary Node and once with the JIT disabled. Both runs use the demo’s early exit. Check that the input and report hashes match the demo. The table times the calculation alone. [Compare full rounds with early exit](RESULTS.md#reproduce-it) on a smaller plan with `node compare.mjs`. For a separate CPU stress case, `node demo.mjs --full` can take minutes.

### Install the test dependencies

Use a standalone checkout. If you copy `queue-bridge` into a matching npm workspace, `npm ci` can replace dependencies used by sibling apps. Run this block from `queue-bridge`. If either check fails, stop and use a separate checkout outside the workspace.

```sh
test -f ./demo.mjs &&
test "$(npm prefix)" = "$(pwd -P)" &&
npm ci --ignore-scripts &&
npm test
```

The tests include a hand-calculated two-week plan, the bundled job, same-length incorrect output and the **published SDK 0.2.0** against a loopback HTTP fixture. [The simulator](sim/hosted-simulator.mjs) models one attempt per run. Neither test path measures hosted latency, capacity, billing or durability.

### Exercise real queue recovery

With local Docker running, make these images available once. The test uses `--pull=never`, random loopback ports, ephemeral credentials and a dedicated network. It ignores application database and Redis URLs.

```sh
docker pull postgres:17-alpine
docker pull redis:7.4-alpine
npm run integration
```

[The integration test](integration/queue.mjs) starts a real BullMQ worker in a child process and exits after PostgreSQL has saved its result. Redis retains the active job. A replacement worker with **no calculation executors** picks up the stalled job after lease expiry and commits the original report. The suite also exercises lock ownership, authorization, a foreign receipt, polling exhaustion, rollback, revised plans and an interrupted transaction. Hosted responses here come from the simulator.

[Two completed jobs can still leave a report missing](RECOVERY.md#why-did-two-completed-jobs-produce-only-one-report). The test also delivers one plan twice and checks both promised revisions against PostgreSQL.

If only the current index matters, [test a missed refresh with `keepLastIfActive`](REFRESH.md). Move the fourth upload across a worker claim and check whether every committed package appears.

## Start with the smallest change

If the application already handles retries, deduplication and authorization, keep its worker intact. Replace only the inline call and keep the existing validation and write logic.

```diff
- const report = allocate(input);
+ const report = await threadExecutor().compute(input);
```

Import `threadExecutor` from [src/executors.mjs](src/executors.mjs). The queue can now service timers while the calculation runs, subject to available CPU. A process exit still interrupts the calculation. Use the rest of the example for durable recovery and a gradual hosted rollout.

## Keep the existing scheduler

1. Find the smallest deterministic calculation. Here [`allocate(input)`](jobs/allocation.mjs) takes bounded integers, warehouse IDs and SKU IDs and returns JSON. Database reads, secrets, network access, authentication, scheduling and publication stay outside the job.
2. Map [the schema](schema.sql) to the application. `plan_sources`, `plan_members` and `allocation_reports` illustrate existing tables. Add the operation table and enforce uniqueness on the report. Bump the source version atomically for every edit. A recurring report that needs a fresh result must have its own immutable occurrence or version.
3. Use [the PostgreSQL adapter](src/stores/postgres.mjs) with a bounded pool and application authorization. Start on a small cohort and compare with known reports. The example defaults to `thread`.

```js
import { Worker, UnrecoverableError } from "bullmq";
import { createPlanBridge } from "./src/bridge.mjs";
import { createPlanWorker } from "./src/bullmq-worker.mjs";
import { createPostgresStore, membership } from "./src/stores/postgres.mjs";

// pool, queue and connection belong to the application.
const bridge = createPlanBridge({
  store: createPostgresStore(pool),
  authorize: membership(pool),
  rollout: (tenantId) => threadTenants.has(tenantId) ? "thread" : "inline",
});

// Only for a dedicated plan-allocation queue.
const worker = createPlanWorker({
  Worker, UnrecoverableError, queueName: queue.name, connection, bridge,
  concurrency: 2,
});
worker.on("error", () => console.error("plan_worker_error"));

// Invoke from the existing request handler or scheduled occurrence.
// Derive actor and tenant from trusted application state.
const { operationKey, jobId } = await bridge.requestPlan({ tenantId, actorId, planId }, queue);
```

If a plan edit must also schedule work, a crash between committing the edit and calling Redis can leave the plan unprocessed. [Record a request in the same database transaction](RECOVERY.md#when-a-plan-edit-must-also-enqueue-work) and schedule the relay in your application. Use the direct call above for requests you can already recover.

Save `jobId` for BullMQ inspection and `operationKey` for database recovery. Concurrent direct calls from the same actor for this operation share a live queue entry. With the outbox, each recorded request gets its own delivery and retries of that request can share a live job. Both paths check permissions and share one durable report per operation. Completed deliveries are removed by default. Always read report status from the database, even if the queue entry is gone.

On a shared queue, keep the existing worker and dispatch only `plan-allocation` jobs to `createPlanProcessor({ UnrecoverableError, bridge })` from [the BullMQ adapter](src/bullmq-worker.mjs). This keeps retry classification and error handling in both setups.

Only trusted producers may write to the queue. A payload contains the three IDs and the source version. Treat those IDs and Redis as private. Worker results contain status metadata. Read the actual report through the application's authorized, tenant-scoped database query. Do not put reports, raw service errors, access tokens or source rows in queue logs.

The application supplies `authorize(tenantId, actorId, { planId, transaction })`. It must return the boolean `true` to grant access. The bridge calls it at enqueue, on delivery and again before publication. The last call must query through the supplied PostgreSQL transaction, locking the rows that grant access. The sample locks tenant membership with `FOR SHARE`. Add resource-specific permissions if required. Revocation blocks publication. A worker that has already submitted data cannot recall it.

## Optional hosted cohort

[The TypeScript entry](jobs/plan-allocation.ts) and [manifest](jobs/plan-allocation.json) work with `primitivectl` 0.2.0. Its builder requires a matching `jobs/NAME.ts` and JSON manifest. The shared module lives under `jobs/` so the application and deployed bundle use the same code. Validation is local. [Install the test dependencies](#install-the-test-dependencies) first for esbuild and the SDK. Keep the signed CLI on your PATH separately.

```sh
primitivectl validate jobs/plan-allocation.ts --json
```

The [signed CLI](https://primitivesystems.dev/docs/install) should report `mode: "offline"`, `status: "preview"` and `reservedSeconds: 1320`. The command uploads nothing and reserves no credit. A submitted run would reserve two attempts of 600 seconds plus 60 seconds of overhead each. At the [current rate](https://primitivesystems.dev/pricing), that holds **$0.132** against available credit. Unused credit is released on settlement. Check both workspace credit and project headroom in Usage.

If the queue process exits after submitting work, reuse the existing operation key and snapshot. Read the saved run ID first. A retry can recover a retained receipt or start work if the first request never arrived. [Limit submissions to one](RECOVERY.md#can-i-stop-after-one-uncertain-submission) when another send would be unsafe. [Check for a 402 or 429](RECOVERY.md#what-happens-if-the-service-returns-402-or-429) before retrying a failed delivery. Existing example databases need the [new column](RECOVERY.md#upgrading-an-existing-example-database) before upgrading. Before changing a version or switching modes, [check the pending rows](RECOVERY.md#roll-back-a-cohort).

**Check who can activate a version before enabling hosted work.** With SDK 0.2.0, `expectedVersionId` is a [receipt check](src/hosted.mjs). The service selects the active version when it accepts a new run. If that version changes, it can receive the input and consume credit before the bridge rejects the result. Listing versions first leaves the same race. Use only inputs approved for every version that could become active. If a specific version must run, keep the calculation local.

[Check one synthetic hosted run](HOSTED.md) before connecting the worker. The walkthrough verifies the complete JSON report and reconciles the credit hold. See also [a measured lost-response test](RESULTS.md#one-hosted-recovery) with a version change.

### Connect the worker

Review the bundle, target, maximum reservation and data policy before activating a job in an authorized project. Record the reviewed version ID and configure [the server-side SDK adapter](src/primitive.mjs). Keep that credential out of the browser, job input and bundle. The variable names below are application choices.

```js
import { primitiveTarget } from "./src/primitive.mjs";

const hosted = primitiveTarget({
  apiKey: process.env.JOBS_API_KEY,
  baseUrl: process.env.JOBS_API_URL,
  projectId: process.env.PLAN_PROJECT_ID,
  environment: process.env.PLAN_ENVIRONMENT,
  expectedVersionId: process.env.PLAN_VERSION_ID,
  compare: true,
});
const bridge = createPlanBridge({
  store: createPostgresStore(pool),
  authorize: membership(pool),
  rollout: (tenantId) => canaryTenants.has(tenantId) ? "hosted" : "thread",
  hosted,
});
```

Start with `compare: true`. The worker computes a local thread reference and compares the entire canonical report, including costs and checksum, before saving the candidate. This pays for both calculations and can detect a changed deployment or corrupt response. Both paths share the same algorithm, so also check known business answers. After reviewing equivalent outputs, set `compare: false` for new operations to offload the CPU fully. That path checks identity, input digest, priority, capacity, demand and cost bounds. It trusts the reviewed job for exact cost and checksum.

### Boundaries to check before rollout

- **Data.** Only the operation hash, dimensions, pass count, warehouse and SKU IDs, capacity, priority and demand leave the application. These fields can still be sensitive. Use approved pseudonymous identifiers or stay local. The operation table contains the full input and temporarily the staged result. Restrict access and apply your retention policy without discarding recovery keys for live work.
- **Size.** Up to 1,200 SKUs, 52 weeks and 16 warehouses. Primitive input is limited to 262,144 JSON bytes and output to 65,536. The bridge checks input before any SDK call. A plan that exceeds the transport limit can still use a thread if it fits the local parser.
- **Time and capacity.** Threads default to ten minutes and a 256 MiB old-generation limit. They share the host and provide no security sandbox. Inline CPU cannot be preempted from its own event loop. The manifest allows two attempts of 600 seconds each. Queue concurrency bounds simultaneous local threads. Hosted execution has its own concurrency limit. An active BullMQ delivery still occupies a worker slot during [polls and waits within that delivery](src/hosted.mjs). A pending run releases the slot once BullMQ schedules the next delivery. Check project limits and peak arrivals.
- **Cost.** Measure queue delay, worker CPU time, restart frequency and end-to-end completion under peak load. Compare the cost of reserved local capacity with the sum of billed hosted attempts, including retries and superseded runs, divided by reports actually published. Include local verification CPU while comparison is enabled. Keep engineering time separate.

See [recovery and rollback](RECOVERY.md) for the durable state, retry budgets and operator actions.
