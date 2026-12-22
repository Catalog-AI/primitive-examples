import { createPostgresStore, membership } from "../src/stores/postgres.mjs";
import { ValidationError, parsePlanInput } from "../src/allocation.mjs";
import { BridgeError, inlineExecutor, threadExecutor } from "../src/executors.mjs";
import { allowed, digest, finalResult, operationKey, parseJobData, planInput, validatedResult } from "../src/operation.mjs";

// The operation itself is the queue entry. No second message or lease to reconcile.
export const queueSchema = `
  ALTER TABLE plan_operations
    ADD COLUMN requested_by text,
    ADD COLUMN deliveries integer NOT NULL DEFAULT 0,
    ADD COLUMN ready_at timestamptz NOT NULL DEFAULT now();
  CREATE INDEX pending_allocations ON plan_operations (ready_at, operation_key)
    WHERE state = 'pending' AND requested_by IS NOT NULL;
`;

async function transaction(pool, fn) {
  const tx = await pool.connect();
  try {
    await tx.query("BEGIN");
    const result = await fn(tx);
    await tx.query("COMMIT");
    return result;
  } catch (error) {
    await tx.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    tx.release();
  }
}

export function enqueue(pool, data) {
  const job = parseJobData(data);
  const { tenantId, actorId, planId, sourceVersion } = job;
  return transaction(pool, async (tx) => {
    if (!(await allowed(membership(pool), job, tx))) throw Error("forbidden");
    const source = await createPostgresStore(pool).currentSource(tenantId, planId, tx);
    if (source?.sourceVersion !== sourceVersion) throw Error("stale source");
    const key = operationKey(tenantId, planId, sourceVersion);
    const input = planInput(key, source.plan);
    const inserted = await tx.query(`
      INSERT INTO plan_operations (tenant_id, plan_id, source_version, operation_key,
        input_json, input_digest, mode, requested_by)
      VALUES ($1,$2,$3,$4,$5,$6,'inline',$7)
      ON CONFLICT (tenant_id, plan_id, source_version) DO NOTHING
    `, [tenantId, planId, sourceVersion, key, JSON.stringify(input), digest(input), actorId]);
    if (!inserted.rowCount) {
      const existing = await tx.query("SELECT input_digest FROM plan_operations WHERE operation_key=$1", [key]);
      if (existing.rows[0]?.input_digest !== digest(input)) throw Error("source changed without a version bump");
    }
    return { key, inserted: inserted.rowCount === 1 };
  });
}

// Check a stored entry before it can repeatedly roll back the oldest claim.
// enqueue writes these fields together, but an import may not have done so.
function storedJob(row) {
  if (row.deliveries < 0 || row.deliveries === 2147483647) return null;
  try {
    const job = parseJobData({
      tenantId: row.tenant_id, planId: row.plan_id,
      sourceVersion: row.source_version, actorId: row.requested_by,
    });
    const key = operationKey(job.tenantId, job.planId, job.sourceVersion);
    const input = parsePlanInput(JSON.parse(row.input_json));
    if (row.operation_key !== key || input.operationKey !== key ||
        JSON.stringify(input) !== row.input_json || digest(input) !== row.input_digest) return null;
    return job;
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof ValidationError ||
        (error instanceof BridgeError && error.code === "invalid_job")) return null;
    throw error;
  }
}

export async function next(tx) {
  const { rows: [row] } = await tx.query(`
    SELECT * FROM plan_operations
    WHERE state = 'pending' AND requested_by IS NOT NULL AND hosted_target IS NULL
      AND ready_at <= clock_timestamp()
      AND (lease_until IS NULL OR lease_until <= clock_timestamp())
    ORDER BY ready_at, operation_key FOR UPDATE SKIP LOCKED LIMIT 1
  `);
  if (!row) return null;
  // A pending local job should have neither a remote submission nor a report.
  // Keep contradictory evidence for review, even if the input is also invalid.
  const review = row.mode === "hosted" || row.submit_attempts > 0 ||
    row.submit_limit !== null || row.expected_version_id !== null || row.compare !== null ||
    (await tx.query(`
      SELECT 1 FROM allocation_reports WHERE tenant_id=$1 AND plan_id=$2 AND source_version=$3
    `, [row.tenant_id, row.plan_id, row.source_version])).rowCount > 0;
  const job = review ? null : storedJob(row);
  if (!job) {
    const result = await tx.query(review ? `
      UPDATE plan_operations SET ready_at='infinity', error_code=COALESCE(error_code,'reconcile'),
        updated_at=now() WHERE operation_key=$1
    ` : `
      UPDATE plan_operations SET state='blocked', error_code='invalid_queue_entry',
        lease_id=NULL, lease_until=NULL, updated_at=now() WHERE operation_key=$1
    `, [row.operation_key]);
    if (result.rowCount !== 1) throw Error("queue entry changed");
    return review ? { state: "pending", code: "reconcile" }
      : { state: "blocked", code: "invalid_queue_entry" };
  }
  const op = {
    ...job, operationKey: row.operation_key, inputJson: row.input_json, inputDigest: row.input_digest,
    mode: row.mode, stagedOutput: row.staged_output, outputDigest: row.output_digest,
  };
  return { job, op, deliveries: row.deliveries };
}

async function compute(op, executor) {
  const raw = await executor.compute(JSON.parse(op.inputJson));
  op.stagedOutput = validatedResult(op, raw);
  op.outputDigest = digest(op.stagedOutput);
  op.mode = executor.mode;
}

// Baseline. A dead connection rolls the entire transaction back. The CPU
// calculation holds the row lock and a database connection until it finishes.
export function simple(pool, { beforeCommit } = {}) {
  return transaction(pool, async (tx) => {
    const row = await next(tx);
    if (!row || row.state) return row;
    const { job, op } = row;
    const authorize = membership(tx);
    let result = { state: "blocked", errorCode: "forbidden" };
    if (await allowed(authorize, job)) {
      if (!op.stagedOutput && !op.outputDigest) await compute(op, inlineExecutor);
      if (await allowed(authorize, job, tx)) {
        const source = await createPostgresStore(pool).currentSource(job.tenantId, job.planId, tx);
        result = finalResult(op, source);
      }
    }
    if (result.state === "written") {
      await tx.query(`
        INSERT INTO allocation_reports (tenant_id, plan_id, source_version, operation_key, mode, output)
        VALUES ($1,$2,$3,$4,$5,$6)
      `, [job.tenantId, job.planId, job.sourceVersion, op.operationKey, op.mode, result.output]);
    }
    await tx.query(`
      UPDATE plan_operations SET state=$2, error_code=$3, mode=$4, output_digest=$5,
        staged_output=NULL, lease_id=NULL, lease_until=NULL, deliveries=deliveries+1
      WHERE operation_key=$1
    `, [op.operationKey, result.state, result.errorCode, op.mode, op.outputDigest]);
    await beforeCommit?.(tx);
    return { state: result.state };
  });
}

// Repair. Select and replace an expired lease under the same short lock.
// The bridge store owns the token and validates it again on save and finish.
async function claim(pool, leaseMs) {
  return transaction(pool, async (tx) => {
    const row = await next(tx);
    if (!row || row.state) return row;
    if (row.deliveries >= 3) {
      await tx.query(`
        UPDATE plan_operations SET state='blocked', error_code='retry_limit',
          lease_id=NULL, lease_until=NULL WHERE operation_key=$1
      `, [row.op.operationKey]);
      return { state: "blocked" };
    }
    const op = await createPostgresStore(tx).claim(row.op, leaseMs);
    await tx.query(`
      UPDATE plan_operations SET deliveries=deliveries+1,
        ready_at=clock_timestamp() + interval '250 milliseconds' * (deliveries+1)
      WHERE operation_key=$1
    `, [op.operationKey]);
    return { op, job: row.job };
  });
}

export async function leased(pool, {
  executor = threadExecutor({ timeoutMs: 45_000 }), leaseMs = 60_000, afterSave,
} = {}) {
  const started = performance.now();
  const row = await claim(pool, leaseMs);
  const claimMs = performance.now() - started;
  if (!row || row.state) return row;
  const { op, job } = row;
  const store = createPostgresStore(pool);
  const authorize = membership(pool);
  const resumed = Boolean(op.stagedOutput);
  let saveMs = 0;
  async function block(code) {
    await store.save({ ...op, state: "blocked", errorCode: code });
    return { state: "blocked", code };
  }
  try {
    if (!(await allowed(authorize, job))) return await block("forbidden");
    if (!resumed) {
      if (op.outputDigest) return await block("checkpoint_missing");
      await compute(op, executor);
      const saving = performance.now();
      await store.save(op);
      saveMs = performance.now() - saving;
      await afterSave?.(op);
    }
    const publishing = performance.now();
    const result = await store.finish(op, job, authorize);
    if (result.state === "forbidden") return await block("forbidden");
    return { state: result.state, resumed, claimMs, saveMs, publishMs: performance.now() - publishing };
  } catch (error) {
    if (error.permanent) return await block("invalid_job_or_result");
    // Transient failures surface to the poller. A hard kill skips release,
    // so the next poller must wait for lease expiry in PostgreSQL.
    throw error;
  } finally {
    await store.release(op);
  }
}
