# Recovery and rollback

The operation key is derived from tenant, plan and immutable source version. Each claim has a fresh lease token and a PostgreSQL deadline. Every write checks both. A worker that misses its deadline loses the right to publish even if it eventually obtains a result.

## What redelivery does

| Durable state | Action |
| --- | --- |
| Pending with an active lease | Raise retryable `operation_busy`. A hard stop leaves the lease in place until expiry. |
| Pending without an attempted submission or saved result | Apply the current rollout. |
| Pending with hosted target saved, receipt unknown | Check the SDK identity and saved limit. If allowed, resubmit the same input and key to the same origin, workspace, project, environment and job. A timeout or malformed response cannot prove rejection. |
| Run ID saved | Poll by ID. Require the same job and version. Never create a replacement run automatically. |
| Validated output saved | Skip computation and SDK calls. Recheck membership, source version, source digest and output digest before inserting the report and closing the operation in one transaction. |
| Written | Return duplicate status. |
| Superseded | Publish nothing for this version. Already accepted remote work may still be billed. |
| Conflict or failed | Preserve the error. Inspect the original request or failed run before deliberately starting any new work. |
| Blocked | The service paused a submission or the attempt budget ran out. Reconcile before any further send. |

A crash before the result checkpoint can require local recomputation. An accepted hosted calculation can continue through the crash. A crash after committing the report but before acknowledging BullMQ returns to the duplicate path.

## Why did two completed jobs produce only one report?

Suppose two plans are due. BullMQ delivers the first plan twice. Both calls return `status: "written"`, but the second also returns `duplicate: true`. The second plan never reached the worker. A chart counting completions shows two successes.

Start with the plan revisions the application promised **before dispatch**. [Join those revisions to the committed reports](coverage.sql). A list built from received jobs, operation records or completed reports would omit the missing plan.

Reproduce this with [the local integration test](README.md#exercise-real-queue-recovery). Run `npm run integration` in `queue-bridge/` after setup. The test uses real BullMQ, Redis and PostgreSQL. It runs the same sequence in a thread and with a simulated job service.

| Checkpoint | Due | Matching reports | No operation | Complete |
| --- | ---: | ---: | ---: | --- |
| First plan delivered twice | 2 | 1 | 1 | No |
| Second plan delivered separately | 2 | 2 | 0 | Yes |

The simulated service also loses one acknowledgement. After recovery, three submission calls account for two accepted runs. Only the simulator knows that count. Database rows alone cannot establish hosted usage.

Both plans allocate ten units and have the same allocation checksum. One leaves five units unfilled, the other seven. The [test](integration/queue.mjs) compares the entire report with hand-calculated answers, including the input digest and unmet demand.

### Check one set of due reports

Run the query in a trusted server process after authorizing access to the tenant and every plan. Use a private, independently reviewed list for one observation window. Each entry supplies `plan_id`, `source_version` and `expected`, the full reference output for that operation. Keep it out of logs.

```js
import { readFile } from "node:fs/promises"

const sql = await readFile(new URL("./coverage.sql", import.meta.url), "utf8")
const { rows: [counts] } = await pool.query(sql, [tenantId, JSON.stringify(due)])
```

| Count | Inspect next |
| --- | --- |
| `invalid` | A duplicate or incomplete reference row. Fix the list. Malformed input can also raise a query error. |
| `no_operation` | Check the source revision, outbox, queue and authorization. The worker might still pick it up. |
| `no_report` | An operation exists. Check its state, lease and any saved run ID before taking action. |
| `mismatch` | Compare the operation state and stored result with the approved reference. Withhold the report. |
| `matched` | A written operation has a matching stored report for that revision. |

`complete` requires a nonempty list and a match for every entry. The [example schema](schema.sql) enforces one report per tenant, plan and revision. The check covers only the supplied revisions at read time. Measure deadlines, notices and authorized retrieval separately. A missing result alone never authorizes another launch.

## What if the old run finishes last?

A rollout change can leave two valid calculations for different source revisions. In the [integration test](integration/queue.mjs), the app saves a run ID for revision 1. An edit advances the plan to revision 2. A local thread publishes revision 2 before the simulated remote service finishes revision 1.

On redelivery, the worker sees the newer source before calling the service. It retains the old run ID for reconciliation, makes no additional identity lookup, poll or submission, and leaves the complete revision 2 report unchanged. The late run succeeded and still produced no application report.

An edit can also happen *after* the initial read. Recheck the source and permission in the [final transaction](src/stores/postgres.mjs). The [PostgreSQL exercise](postgres/README.md#can-an-older-worker-still-publish) forces this order while the older worker still owns its lease. Discarding the output cannot cancel or refund an accepted run.

## When a plan edit must also enqueue work

If your app already has a reliable delivery mechanism, keep it. Otherwise a crash after the plan commits but before `queue.add` can lose the request. The operations table has no row until a worker claims the plan.

Apply [outbox.sql](outbox.sql) once in the application's PostgreSQL database. In the transaction that edits the plan, use [recordPlan](src/stores/outbox.mjs) in place of a direct `requestPlan`. Pass the same checked-out client and authorization policy. Roll back on any error. Only return the saved identifiers after commit.

```js
import { recordPlan, relayPlan } from "./src/stores/outbox.mjs";

// Inside the app's existing transaction, after writing the new source version.
// Derive the scope from trusted application state.
const intent = await recordPlan(tx, { tenantId, planId, actorId }, authorize);
// intent includes requestId, operationKey and sourceVersion.

// Separately, schedule this bounded drain on the server, including after restarts.
// Give the producer a finite Redis command timeout and retry budget.
async function drain() {
  for (let n = 0; n < 20; n++) {
    try {
      if (!(await relayPlan(pool, bridge, queue))) break;
    } catch {
      console.error("plan_dispatch_unconfirmed");
      break;
    }
  }
}
```

The relay claims one row without holding a database lock over Redis. It rechecks authorization and only enqueues the recorded version. Changed or removed sources become `superseded`. A denied actor needs a new authorized request. A lost acknowledgement can cause another delivery. BullMQ combines retries of the same outbox row while its job is live. The report constraint handles another delivery after completion.

Suppose access returns while a worker is finishing a denial. Record a new request after access returns. It gets its own job even if the actor, plan and version are identical. That job can publish the saved calculation after the usual checks. Upgrade every relay before relying on this behavior.

Separate rows can increase queue traffic. When two authorized requests overlap, one can back off on `operation_busy` and later return `status: "written"` with `duplicate: true`. Both jobs can report success for a single report. Count committed reports. For a charge or notification, record a unique intent in the report transaction and use the same idempotency key on every attempt to deliver it.

Each claim lasts one minute. The relay locks the row again before checking the deadline and attempt number. A late reply raises `dispatch_claim_lost` even if Redis accepted the job. Let a later tick reclaim the request. Never treat a timeout as evidence of failure.

Use tenant-scoped access to inspect `plan_outbox` by request ID. Alert on old pending rows, especially those with `attempts >= 20 and due_at <= now()`. These have exhausted automatic dispatch. Reconcile the queue and operation before making another request. Never reset the attempt counter in place because it fences late replies. Keep the row through reconciliation, then apply your retention policy.

`queued` means Redis acknowledged the job. Read report status from the database. Keep your Redis durability and failed-job recovery procedures. This example does not recover a subsequently lost Redis database.

## Can I stop after one uncertain submission?

Yes. Pass `maxSubmitAttempts: 1` to [createPlanBridge](src/bridge.mjs) before the first delivery. The example's [SDK client](src/primitive.mjs) sets `retries: 0`. Keep both settings when a later first execution would be unacceptable. Configure every worker consistently. Automatic retries in a proxy or a custom client would add sends outside this count.

The [worker](src/hosted.mjs) saves the attempt count and limit together before sending. It can spend the attempt even if the process dies before the request leaves. If the last reply goes missing, a replacement worker can put the operation on hold without another network call. A new limit of five cannot turn one attempt into five. A lower limit takes effect for future sends and is saved with the next attempt. An accepted job can still run, retry and incur charges. A saved run ID still permits polling.

**A timeout leaves two possibilities.** The service might have accepted the request or never received it. Resubmitting an identical request can recover a retained receipt or start the first run on the active version. Only allow resubmission when both outcomes are acceptable. Never use a single matching history row as a receipt. Another request can share the same job, version and timestamp. The [SDK test](https://github.com/primitivesystemsdev/typescript-sdk/blob/51d04df3a3818872b3f2f9a61ded978f0714326b/sdk.test.mjs) reproduces this ambiguity.

Run `node --test test/sdk.test.mjs` in this directory after installation. The real 0.2.0 client talks only to a loopback fixture. The test drops the response before and after simulated acceptance. In both cases the bridge sends one POST across two deliveries, writes no report and ends in `blocked` with `submit_unconfirmed`. A separate case interrupts the write of that final state. The [PostgreSQL test](integration/queue.mjs) checks lease replacement and older rows.

### Upgrading an existing example database

Fresh installs use [schema.sql](schema.sql). For the previous example schema, pause consumers and drain active leases before the change. Apply this once through your normal migration process, then deploy the updated workers together.

```sql
alter table plan_operations add column submit_limit integer
  check (submit_limit between 1 and 20 and submit_attempts <= submit_limit);
```

Keep existing limits unknown. A previous attempt with no saved limit or run ID goes on hold on the next eligible delivery. A known run ID can still be read. To roll back, stop new hosted assignments and reconcile pending operations before returning to older code. Leave the column and its constraint in place until all affected operations are resolved.

## What happens if the service returns 402 or 429?

The worker stops the current BullMQ delivery on either response. Check the failed job code before requesting another delivery.

| Failed job code | Next action |
| --- | --- |
| `identity_paused_402` or `identity_paused_429` | The identity check stopped before a send in this delivery. Check for earlier attempts. |
| `status_paused_402` or `status_paused_429` | Keep the receipt. A later authorized delivery can poll the same run. |
| `submit_paused_402` or `submit_paused_429` | A saved hold blocks new submissions for this operation even with attempts left. An earlier POST may have succeeded. |
| Submission code ending in `_hold_unknown` | The worker could not confirm the database write. Pause dispatch and workers immediately. Inspect the row and in-flight requests. |

Check available credit or the applicable service limit. Respect any server retry window. The worker never schedules an automatic send for the end of that window. [Reconcile the request](#resume-a-retained-failed-job) before approving a new send.

A crash or lost database write can leave a pending row. After its lease expires a different delivery may submit again. Set [the one-attempt limit](#can-i-stop-after-one-uncertain-submission) from the start if a second POST is unacceptable. Even a saved hold cannot recall a request that a worker already counted.

The [queue test](integration/queue.mjs) simulates acceptance with a lost reply, then a 429. One run exists. Redelivering after a switch to threads makes no further submission and writes no local replacement. The [loopback tests](test/sdk.test.mjs) also interrupt the hold write before and after commit.

## Retry budgets

By default the example submits at most five times per operation, using the SDK with automatic retries disabled and a ten-second per-request timeout. Each delivery normally polls once. The queue defaults to 240 attempts and ten-second fixed backoff. The 239 waits sum to 39 minutes and 50 seconds, plus processing and queueing. Budget for peak queue delays, remote attempts, the optional comparison and recovery after a hard stop. The default operation lease is 15 minutes. Size it above a single delivery's maximum work, including reference calculation and database waits. A longer lease also delays recovery after a crash.

A result that becomes available just after the final poll can leave the application waiting even when the remote run succeeds. Run `node --test test/recovery-clock.test.mjs` from this directory to [replay that boundary](test/recovery-clock.test.mjs) without Redis or an account. A stand-in queue advances only for backoff. A new worker recovers the saved run after a manual redelivery and writes one report, even after a switch to threads. Measure actual delivery times before setting your retry budget.

Configure bounded database connection, lock and statement timeouts on the application pool. Keep BullMQ's own stall detection enabled. A worker-thread timeout closes the operation. Queue backoff handles transient read failures and incomplete runs. A 404, missing output, wrong version, denied read or unrecognized receipt on status lookup stops automatic polling and preserves the pinned identity. Inspect it before retrying.

## Resume a retained failed job

Inspect failed jobs and aged operations together. Scope operator access to the tenant. This read deliberately omits inputs, output and credentials.

```sql
select operation_key, state, mode, submit_attempts, submit_limit,
       remote_run_id, remote_version_id,
       expected_version_id, error_code, lease_until, staged_output is not null as staged
from plan_operations
where tenant_id = $1 and operation_key = $2;
```

For ordinary polling exhaustion with a known run ID, verify the original target, actor access and source. After correcting the issue, look up the failed BullMQ delivery using the `jobId` returned by `requestPlan`. A new authorized request after a terminal queue outcome gets a fresh delivery budget, but keeps the durable state, submission counter and receipt.

```js
const job = await queue.getJob(jobId);
if (job?.name === "plan-allocation" &&
    job.data.tenantId === tenantId && job.data.actorId === actorId &&
    job.data.planId === planId && job.data.sourceVersion === sourceVersion &&
    await job.isFailed()) {
  await job.retry("failed", { resetAttemptsMade: true, resetAttemptsStarted: true });
}
```

For `failed / unexpected_job_version`, inspect the saved run ID, actual version and expected version before taking any action. The submission succeeded and the bridge withheld the report. Check the run state, credit use and what data the accepted version received. Pause new hosted assignments while reconciling. Switching the rollout to `thread` does not recall accepted inputs. Never clear the old receipt to force another submission.

**A lease protects database writes. It cannot recall a request.** Stop prior submitters and account for delayed or in-flight sends before repairing a row. A paused worker could resume after losing its lease, send its already counted request and lose the right to save the receipt. An expired lease alone cannot establish rejection.

For a `blocked` operation with `submit_unconfirmed`, `submit_paused_402` or `submit_paused_429`, **do not clear the key, change targets, or switch to local execution**. Confirm that the original service still retains the idempotency record or can rule out acceptance. Keep the operation blocked if this cannot be established. If another send is approved, use a reviewed, tenant-scoped repair after the lease ends. Return only that row to pending, clear its error, preserve the counter and set its `submit_limit` to the current count plus one, up to 20. The worker configuration must permit that attempt. Increasing the worker setting alone cannot reopen a blocked operation. Never attach a guessed run ID. A replay or a new key can incur another charge.

Revoked membership returns only `forbidden`. Another authorized actor can request the same source immediately. With direct `requestPlan` calls, wait for the denied delivery to complete and access to return before retrying as the same actor. A [new outbox row](#when-a-plan-edit-must-also-enqueue-work) can be recorded as soon as access returns. Retained job history does not block either request. A changed plan needs a new version. Reusing a version for changed data fails the digest check.

## Roll back a cohort

1. Change that tenant's rollout to `thread`. Unsubmitted work follows the new choice. The bridge preserves the target, expected version and comparison policy from the first attempted submission.
2. Keep the SDK credential, original job, matching worker code and database tables available while previous operations drain. A changed credential must resolve to the same project and environment. Correct any target mismatch before retrying. When changing the calculation itself, keep the old worker implementation available until its comparison cohort drains.
3. Inspect outstanding rows and failed queue entries. Reconcile blocked or superseded remote work separately. Changing rollout does not cancel accepted runs or refund their cost.

```sql
select state, count(*)
from plan_operations
where tenant_id = $1 and hosted_target is not null and state in ('pending', 'blocked')
group by state;
```

Remove the hosted dependency only after reconciling those rows and any outstanding runs. Preserve the unique report key and operation history through the longest permitted redelivery window.
