import { randomUUID } from "node:crypto";
import { BridgeError } from "../executors.mjs";
import { allowed, finalResult } from "../operation.mjs";

const owned = `operation_key = $1 and tenant_id = $2 and lease_id = $3
  and state = 'pending' and lease_until > clock_timestamp()`;
const token = (op) => [op.operationKey, op.tenantId, op.leaseId];
const checked = (result) => {
  if (result.rowCount !== 1) throw new BridgeError("lease_lost");
  return result.rows[0];
};
const toOp = (r) => ({
  tenantId: r.tenant_id,
  planId: r.plan_id,
  sourceVersion: r.source_version,
  operationKey: r.operation_key,
  inputJson: r.input_json,
  inputDigest: r.input_digest,
  mode: r.mode,
  state: r.state,
  leaseId: r.lease_id,
  hostedTarget: r.hosted_target,
  compare: r.compare,
  submitAttempts: r.submit_attempts,
  submitLimit: r.submit_limit,
  remoteRunId: r.remote_run_id,
  remoteVersionId: r.remote_version_id,
  expectedVersionId: r.expected_version_id,
  stagedOutput: r.staged_output,
  outputDigest: r.output_digest,
  errorCode: r.error_code,
});

// This demo's membership authorizes every plan in the tenant. Adapt both the
// permission predicate and the rows locked here to the app's real policy.
export const membership =
  (pool) =>
  async (tenantId, actorId, { transaction }) => {
    const result = await (transaction ?? pool).query(
      "select 1 from plan_members where tenant_id = $1 and actor_id = $2" +
        (transaction ? " for share" : ""),
      [tenantId, actorId],
    );
    return result.rowCount === 1;
  };

export function createPostgresStore(pool) {
  async function currentSource(tenantId, planId, transaction) {
    const result = await (transaction ?? pool).query(
      "select source_version, plan from plan_sources where tenant_id = $1 and plan_id = $2" +
        (transaction ? " for share" : ""),
      [tenantId, planId],
    );
    const row = result.rows[0];
    return row ? { sourceVersion: row.source_version, plan: row.plan } : null;
  }

  return {
    currentSource,
    async claim(row, leaseMs) {
      const args = [
        row.tenantId,
        row.planId,
        row.sourceVersion,
        row.operationKey,
      ];
      const result = await pool.query(
        `insert into plan_operations (tenant_id, plan_id, source_version, operation_key,
           input_json, input_digest, mode, lease_id, lease_until)
         values ($1,$2,$3,$4,$5,$6,$7,$8,clock_timestamp() + $9 * interval '1 millisecond')
         on conflict (tenant_id, plan_id, source_version) do update
           set lease_id = excluded.lease_id, lease_until = clock_timestamp() + $9 * interval '1 millisecond',
               updated_at = now()
           where plan_operations.operation_key = excluded.operation_key
             and plan_operations.state = 'pending'
             and (plan_operations.lease_id is null or plan_operations.lease_until <= clock_timestamp())
         returning *`,
        [
          ...args,
          row.inputJson,
          row.inputDigest,
          row.mode,
          randomUUID(),
          leaseMs,
        ],
      );
      if (result.rowCount) return toOp(result.rows[0]);
      const existing = (
        await pool.query(
          `select * from plan_operations where tenant_id=$1 and plan_id=$2 and source_version=$3 and operation_key=$4`,
          args,
        )
      ).rows[0];
      if (!existing)
        throw new BridgeError("scope_mismatch", { permanent: true });
      if (existing.state === "pending") throw new BridgeError("operation_busy");
      return toOp(existing);
    },

    // Every mutation, including terminal errors and staging, is fenced by the
    // current lease token AND expiry. A late worker cannot close a new claim.
    async save(op) {
      try {
        checked(
          await pool.query(
            `update plan_operations set mode=$4, hosted_target=$5, compare=$6, submit_attempts=$7,
             remote_run_id=$8, remote_version_id=$9, staged_output=$10, output_digest=$11,
             state=$12, error_code=$13, expected_version_id=$14, submit_limit=$15, updated_at=now()
           where ${owned} and (hosted_target is null or hosted_target = $5)
             and submit_attempts <= $7 and (submit_limit is null or $15 <= submit_limit)
             and (remote_run_id is null or (remote_run_id = $8 and remote_version_id = $9))`,
            [
              ...token(op),
              op.mode,
              op.hostedTarget,
              op.compare,
              op.submitAttempts,
              op.remoteRunId,
              op.remoteVersionId,
              op.stagedOutput,
              op.outputDigest,
              op.state,
              op.errorCode,
              op.expectedVersionId,
              op.submitLimit,
            ],
          ),
        );
      } catch (error) {
        if (error.code === "23505")
          throw new BridgeError("scope_mismatch", { permanent: true });
        throw error;
      }
    },

    async release(op) {
      await pool.query(
        `update plan_operations set lease_id=null, lease_until=null
         where operation_key=$1 and tenant_id=$2 and lease_id=$3`,
        token(op),
      );
    },

    async supersede(key, tenantId) {
      const result = await pool.query(
        `update plan_operations set state='superseded', staged_output=null, updated_at=now()
         where operation_key=$1 and tenant_id=$2 and state='pending'
         and (lease_id is null or lease_until <= clock_timestamp())`,
        [key, tenantId],
      );
      if (!result.rowCount) {
        const pending = await pool.query(
          "select 1 from plan_operations where operation_key=$1 and tenant_id=$2 and state='pending'",
          [key, tenantId],
        );
        if (pending.rowCount) throw new BridgeError("operation_busy");
      }
    },

    async finish(claim, job, authorize) {
      const tx = await pool.connect();
      try {
        await tx.query("begin");
        const op = toOp(
          checked(
            await tx.query(
              `select * from plan_operations where ${owned} and plan_id=$4 and source_version=$5 for update`,
              [...token(claim), job.planId, job.sourceVersion],
            ),
          ),
        );
        if (
          op.tenantId !== job.tenantId ||
          !(await allowed(authorize, job, tx))
        ) {
          await tx.query("rollback");
          return { state: "forbidden" };
        }
        const source = await currentSource(op.tenantId, op.planId, tx);
        const { state, errorCode, output } = finalResult(op, source);
        if (state === "written") {
          await tx.query(
            `insert into allocation_reports (tenant_id, plan_id, source_version, operation_key, mode, output)
             values ($1,$2,$3,$4,$5,$6)`,
            [
              op.tenantId,
              op.planId,
              op.sourceVersion,
              op.operationKey,
              op.mode,
              output,
            ],
          );
        }
        // Recheck expiry after waiting for locks. A lost lease rolls the
        // insert back too. Never suppress an unexpected unique violation.
        checked(
          await tx.query(
            `update plan_operations set state=$4, error_code=$5, staged_output=null, updated_at=now()
           where ${owned}`,
            [...token(op), state, errorCode],
          ),
        );
        await tx.query("commit");
        return { state, errorCode };
      } catch (error) {
        await tx.query("rollback").catch(() => {});
        throw error;
      } finally {
        tx.release();
      }
    },
  };
}
