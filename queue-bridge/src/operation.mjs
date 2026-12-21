import {
  parsePlanInput,
  parseAllocationOutput,
  sha256,
} from "./allocation.mjs";
import { BridgeError } from "./executors.mjs";

export const JOB_NAME = "plan-allocation";
const SCOPE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export function operationKey(tenantId, planId, sourceVersion) {
  return (
    "qb-v1-" +
    sha256(`${tenantId}\u0000${planId}\u0000${sourceVersion}`).slice(0, 48)
  );
}

const invalid = () => {
  throw new BridgeError("invalid_job", { permanent: true });
};
export function parseScope({ tenantId, planId, actorId }) {
  for (const v of [tenantId, planId, actorId]) {
    if (typeof v !== "string" || !SCOPE_ID.test(v)) invalid();
  }
  return { tenantId, planId, actorId };
}

// Queue payloads contain identifiers only. Never accept a plan, a user-supplied
// idempotency key, a hosted target or a permission decision from the queue.
export function parseJobData(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  if (
    Object.keys(value).sort().join(",") !==
    "actorId,planId,sourceVersion,tenantId"
  )
    invalid();
  const { sourceVersion } = value;
  if (
    !Number.isSafeInteger(sourceVersion) ||
    sourceVersion < 1 ||
    sourceVersion > 2 ** 31 - 1
  )
    invalid();
  return { ...parseScope(value), sourceVersion };
}

export function planInput(key, plan) {
  return parsePlanInput({
    v: 1,
    operationKey: key,
    weeks: plan?.weeks,
    passes: plan?.passes,
    warehouses: plan?.warehouses,
    skus: plan?.skus,
  });
}

export function validatedResult(op, raw) {
  try {
    return parseAllocationOutput(raw, {
      operationKey: op.operationKey,
      input: JSON.parse(op.inputJson),
    });
  } catch {
    throw new BridgeError("invalid_output", { terminal: "failed" });
  }
}

export const digest = (value) => sha256(JSON.stringify(value));

// Called under the operation and source locks. Re-read the persisted result
// (including after a restart), not the last worker's in-memory object.
export function finalResult(op, source) {
  if (!source || source.sourceVersion !== op.sourceVersion)
    return { state: "superseded" };
  let current;
  try {
    current = planInput(op.operationKey, source.plan);
  } catch {
    return { state: "failed", errorCode: "invalid_source" };
  }
  if (
    digest(current) !== op.inputDigest ||
    sha256(op.inputJson) !== op.inputDigest
  ) {
    return { state: "failed", errorCode: "source_changed_without_version" };
  }
  try {
    const output = validatedResult(op, op.stagedOutput);
    if (digest(output) === op.outputDigest) return { state: "written", output };
  } catch (error) {
    if (!(error instanceof BridgeError)) throw error;
  }
  return { state: "failed", errorCode: "checkpoint_mismatch" };
}

export async function allowed(authorize, job, transaction) {
  return (
    (await authorize(job.tenantId, job.actorId, {
      planId: job.planId,
      transaction,
    })) === true
  );
}
