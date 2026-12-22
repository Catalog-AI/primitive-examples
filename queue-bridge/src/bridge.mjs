import { BridgeError, inlineExecutor, threadExecutor } from "./executors.mjs";
import {
  allowed,
  digest,
  JOB_NAME,
  operationKey,
  parseJobData,
  parseScope,
  planInput,
  validatedResult,
} from "./operation.mjs";
import { runHosted } from "./hosted.mjs";

export { JOB_NAME, operationKey, parseJobData };
export { KEY_PATTERN } from "./allocation.mjs";
export const MODES = Object.freeze(["inline", "thread", "hosted"]);
const permanent = (code) => new BridgeError(code, { permanent: true });

export function createPlanBridge({
  store,
  authorize,
  rollout = () => "thread",
  executors = { inline: inlineExecutor, thread: threadExecutor() },
  hosted,
  maxSubmitAttempts = 5,
  leaseMs = 15 * 60_000,
}) {
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 1 || leaseMs > 3_600_000)
    throw permanent("invalid_lease");

  async function requestPlan(
    { tenantId, planId, actorId },
    queue,
    jobOptions = {},
  ) {
    const job = parseScope({ tenantId, planId, actorId });
    if (!(await allowed(authorize, job))) throw permanent("forbidden");
    const source = await store.currentSource(tenantId, planId);
    if (!source) throw permanent("plan_not_found");
    const data = parseJobData({ ...job, sourceVersion: source.sourceVersion });
    const key = operationKey(tenantId, planId, data.sourceVersion);
    const delivery = await queue.add(JOB_NAME, data, {
      attempts: 240,
      backoff: { type: "fixed", delay: 10_000 },
      removeOnComplete: true,
      removeOnFail: false,
      ...jobOptions,
      // Coalesce only unfinished requests from this actor. A retained
      // denial or queue failure must not shadow the next authorized request.
      jobId: undefined,
      deduplication: { id: "plan-" + digest([key, actorId]) },
    });
    return {
      operationKey: key,
      sourceVersion: data.sourceVersion,
      jobId: delivery.id,
    };
  }

  async function release(op, stopDelivery) {
    try {
      await store.release(op);
    } catch (error) {
      // Lease cleanup cannot turn a permanent stop into a queue retry.
      if (!stopDelivery) throw error;
    }
  }

  async function calculate(op) {
    const raw =
      op.mode === "hosted"
        ? await runHosted(op, store, hosted, maxSubmitAttempts)
        : await executors[op.mode].compute(JSON.parse(op.inputJson));
    const output = validatedResult(op, raw);
    const outputDigest = digest(output);
    if (op.compare) {
      // A checksum supplied by the producer cannot certify its own result.
      // Compare the entire canonical report to an independently run baseline.
      const trusted = await executors.thread.compute(JSON.parse(op.inputJson));
      if (digest(validatedResult(op, trusted)) !== outputDigest) {
        throw new BridgeError("comparison_mismatch", { terminal: "failed" });
      }
    }
    op.stagedOutput = output;
    op.outputDigest = outputDigest;
    await store.save(op);
  }

  async function processPlanJob(data) {
    const job = parseJobData(data);
    const { tenantId, planId, sourceVersion } = job;
    if (!(await allowed(authorize, job))) return { status: "forbidden" };
    const key = operationKey(tenantId, planId, sourceVersion);
    const source = await store.currentSource(tenantId, planId);
    if (!source || source.sourceVersion !== sourceVersion) {
      await store.supersede(key, tenantId);
      return { status: "superseded", operationKey: key };
    }
    const input = planInput(key, source.plan);
    const inputJson = JSON.stringify(input);
    const inputDigest = digest(input);
    const mode = rollout(tenantId);
    if (!MODES.includes(mode)) throw permanent("invalid_rollout");
    const op = await store.claim(
      {
        tenantId,
        planId,
        sourceVersion,
        operationKey: key,
        inputJson,
        inputDigest,
        mode,
      },
      leaseMs,
    );
    const drift = op.inputDigest !== inputDigest || op.inputJson !== inputJson;
    if (op.state !== "pending") {
      if (drift) throw permanent("source_changed_without_version");
      if (op.errorCode) throw permanent(op.errorCode);
      return {
        status: op.state,
        operationKey: key,
        duplicate: op.state === "written",
      };
    }

    let releaseLease = true;
    let stopDelivery = false;
    try {
      if (drift) {
        throw new BridgeError("source_changed_without_version", {
          terminal: "failed",
        });
      }
      if (!op.stagedOutput && op.outputDigest)
        throw new BridgeError("checkpoint_missing", { terminal: "failed" });
      if (!op.stagedOutput) {
        // Preserve both an unknown submission and a known run across rollback.
        op.mode = op.hostedTarget ? "hosted" : mode;
        await calculate(op);
      }
      const result = await store.finish(op, job, authorize);
      if (result.state === "forbidden") return { status: "forbidden" };
      if (result.errorCode) throw permanent(result.errorCode);
      return {
        status: result.state,
        operationKey: key,
        mode: op.mode,
        written: result.state === "written",
      };
    } catch (error) {
      stopDelivery = error instanceof BridgeError && error.permanent;
      if (error instanceof BridgeError && error.terminal) {
        op.state = error.terminal;
        op.errorCode = error.code;
        try {
          await store.save(op);
        } catch (writeError) {
          if (!error.code.startsWith("submit_paused_")) throw writeError;
          // Leave any pending lease in place while the operator checks the row.
          releaseLease = false;
          throw permanent(error.code + "_hold_unknown");
        }
      }
      throw error;
    } finally {
      // A hard stop skips this. Only the expired lease's replacement may write.
      if (releaseLease) await release(op, stopDelivery);
    }
  }

  return { requestPlan, processPlanJob };
}
