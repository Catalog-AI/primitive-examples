# Recovery and rollback

The operation key is derived from tenant, plan and immutable source version. Each claim has a fresh lease token and a PostgreSQL deadline. Every write checks both. A worker that misses its deadline loses the right to publish even if it eventually obtains a result.

## What redelivery does

| Durable state | Action |
| --- | --- |
| Pending with an active lease | Raise retryable `operation_busy`. A hard stop leaves the lease in place until expiry. |
| Pending without an attempted submission or saved result | Apply the current rollout. |
| Hosted target saved, receipt unknown | Check the SDK identity. Submit the same canonical input and key to the same origin, workspace, project, environment and job. A timeout or malformed response cannot prove rejection. |
| Run ID saved | Poll by ID. Require the same job and version. Never create a replacement run automatically. |
| Validated output saved | Skip computation and SDK calls. Recheck membership, source version, source digest and output digest before inserting the report and closing the operation in one transaction. |
| Written | Return duplicate status. |
| Superseded | Publish nothing for this version. Already accepted remote work may still be billed. |
| Conflict or failed | Preserve the error. Inspect the original request or failed run before deliberately starting any new work. |
| Blocked | Automatic submission attempts are exhausted. Reconcile first. |

A crash before the result checkpoint can require local recomputation. An accepted hosted calculation can continue through the crash. A crash after committing the report but before acknowledging BullMQ returns to the duplicate path. The application still needs its normal reliable enqueue strategy, such as a transactional outbox when a database update and enqueue must not diverge.

## Retry budgets

The example submits at most five times per operation, using the SDK with automatic retries disabled and a ten-second per-request timeout. Each delivery normally polls once. The queue defaults to 240 attempts and ten-second fixed backoff. The 239 waits sum to 39 minutes and 50 seconds, plus processing and queueing. Budget for peak queue delays, remote attempts, the optional comparison and recovery after a hard stop. The default operation lease is 15 minutes. Size it above a single delivery's maximum work, including reference calculation and database waits. A longer lease also delays recovery after a crash.

Configure bounded database connection, lock and statement timeouts on the application pool. Keep BullMQ's own stall detection enabled. A worker-thread timeout closes the operation. Queue backoff handles transient read failures and incomplete runs. A 404, missing output, wrong version, denied read or unrecognized receipt on status lookup stops automatic polling and preserves the pinned identity. Inspect it before retrying.

## Resume a retained failed job

Inspect failed jobs and aged operations together. Scope operator access to the tenant. This read deliberately omits inputs, output and credentials.

```sql
select operation_key, state, mode, submit_attempts, remote_run_id, remote_version_id,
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

For `blocked / submit_unconfirmed`, **do not clear the key, change targets, or switch to local execution**. Confirm that the original service still retains the idempotency record or can rule out acceptance. Keep the operation blocked if this cannot be established. If a same-key retry is safe, use a reviewed, tenant-scoped repair to return only that row to pending, retain the submission counter and raise the bridge's `maxSubmitAttempts` above that count for the controlled retry. Never attach a guessed run ID. A replay or a new key can incur another charge.

Revoked membership returns only `forbidden`. Another authorized actor can request the same source immediately. The original actor can request it again after the forbidden delivery completes and access is restored. Retained job history does not block either request. A changed plan needs a new version. Reusing a version for changed data fails the digest check.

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
