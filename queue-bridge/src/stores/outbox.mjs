import { BridgeError } from "../executors.mjs";
import { allowed, digest, operationKey, parseScope } from "../operation.mjs";

// Call on the same open transaction as the plan edit. Propagate any failure
// so the caller rolls back both writes. Do not pass the pool as tx.
export async function recordPlan(tx, scope, authorize) {
  const job = parseScope(scope);
  if (!(await allowed(authorize, job, tx)))
    throw new BridgeError("forbidden", { permanent: true });
  const { tenantId, planId, actorId } = job;
  const { rows } = await tx.query(
    `insert into plan_outbox (tenant_id, plan_id, actor_id, source_version)
       select tenant_id, plan_id, $3, source_version from plan_sources
       where tenant_id=$1 and plan_id=$2 for share
     returning id, source_version`,
    [tenantId, planId, actorId],
  );
  if (!rows.length)
    throw new BridgeError("plan_not_found", { permanent: true });
  const { id: requestId, source_version: sourceVersion } = rows[0];
  return {
    requestId,
    sourceVersion,
    operationKey: operationKey(tenantId, planId, sourceVersion),
  };
}

// One scheduled tick. Release the database lock before talking to Redis.
// A failed or interrupted dispatch becomes eligible again after one minute.
export async function relayPlan(pool, bridge, queue) {
  const { rows } = await pool.query(
    `update plan_outbox set attempts=attempts+1,
       due_at=clock_timestamp()+interval '1 minute'
     where id = (select id from plan_outbox
       where state='pending' and attempts < 20 and due_at <= statement_timestamp()
       order by due_at, id limit 1 for update skip locked)
     returning id, attempts, tenant_id, actor_id, plan_id, source_version`,
  );
  const row = rows[0];
  if (!row) return null;
  const scope = {
    tenantId: row.tenant_id,
    planId: row.plan_id,
    actorId: row.actor_id,
  };
  let state = "queued";
  let jobId = null;
  try {
    // Reuse requestPlan's current authorization, job data
    // and retry policy. An older request cannot schedule a newer revision.
    const delivery = await bridge.requestPlan(scope, {
      add(name, data, options) {
        if (data.sourceVersion !== row.source_version)
          throw new BridgeError("source_superseded");
        // Only retries of this request can share a live job. A distinct
        // request may arrive after a worker decides to deny the first one
        // but before BullMQ releases that delivery's key.
        return queue.add(name, data, {
          ...options,
          deduplication: {
            id: "outbox-" + digest([options.deduplication.id, row.id]),
          },
        });
      },
    });
    if (typeof delivery.jobId !== "string" || !delivery.jobId)
      throw new BridgeError("dispatch_unknown");
    jobId = delivery.jobId;
  } catch (error) {
    if (!(error instanceof BridgeError))
      throw new BridgeError("dispatch_unknown");
    if (error.code === "forbidden") state = "forbidden";
    else if (["plan_not_found", "source_superseded"].includes(error.code))
      state = "superseded";
    else throw error;
  }
  const saved = await pool.query(
    // Take the row lock before testing the clock. A plain UPDATE can check
    // expiry, wait behind a reader holding FOR UPDATE, then write too late.
    `with claim as materialized (
       select id, due_at from plan_outbox
       where id=$1 and attempts=$2 and state='pending' for update
     )
     update plan_outbox as o set state=$3, job_id=$4
     from claim where o.id=claim.id and claim.due_at > clock_timestamp()`,
    [row.id, row.attempts, state, jobId],
  );
  if (!saved.rowCount) throw new BridgeError("dispatch_claim_lost");
  return { requestId: row.id, state, jobId };
}
