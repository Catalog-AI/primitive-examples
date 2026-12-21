// Single-process simulator for failure injection. PostgreSQL supplies actual
// row locks, durability, authorization locking and database-clock leases.
import { randomUUID } from "node:crypto";
import { BridgeError } from "../executors.mjs";
import { allowed, finalResult } from "../operation.mjs";

export function createMemoryStore({ now = Date.now } = {}) {
  const sources = new Map();
  const ops = new Map();
  const reports = new Map();
  const runs = new Map();
  const sourceKey = (t, p) => t + "\0" + p;
  const owned = (claim) => {
    const op = ops.get(claim.operationKey);
    if (
      !op ||
      op.tenantId !== claim.tenantId ||
      op.state !== "pending" ||
      !op.leaseId ||
      op.leaseId !== claim.leaseId ||
      now() >= op.leaseUntil
    )
      throw new BridgeError("lease_lost");
    return op;
  };

  return {
    putSource(tenantId, planId, sourceVersion, plan) {
      sources.set(sourceKey(tenantId, planId), {
        sourceVersion,
        plan: structuredClone(plan),
      });
    },
    async currentSource(tenantId, planId) {
      return structuredClone(sources.get(sourceKey(tenantId, planId)) ?? null);
    },
    async claim(row, leaseMs) {
      const op = ops.get(row.operationKey) ?? {
        ...structuredClone(row),
        state: "pending",
        hostedTarget: null,
        compare: null,
        submitAttempts: 0,
        submitLimit: null,
        remoteRunId: null,
        remoteVersionId: null,
        stagedOutput: null,
        outputDigest: null,
        errorCode: null,
      };
      if (
        op.tenantId !== row.tenantId ||
        op.planId !== row.planId ||
        op.sourceVersion !== row.sourceVersion
      ) {
        throw new BridgeError("scope_mismatch", { permanent: true });
      }
      if (op.state === "pending") {
        if (op.leaseId && op.leaseUntil > now())
          throw new BridgeError("operation_busy");
        op.leaseId = randomUUID();
        op.leaseUntil = now() + leaseMs;
        ops.set(op.operationKey, op);
      }
      return structuredClone(op);
    },
    async save(claim) {
      const op = owned(claim);
      if (
        claim.submitAttempts < op.submitAttempts ||
        (op.submitLimit != null &&
          (claim.submitLimit == null || claim.submitLimit > op.submitLimit)) ||
        (claim.submitLimit != null && claim.submitAttempts > claim.submitLimit)
      )
        throw new BridgeError("lease_lost");
      if (op.hostedTarget && op.hostedTarget !== claim.hostedTarget)
        throw new BridgeError("lease_lost");
      if (
        op.remoteRunId &&
        (op.remoteRunId !== claim.remoteRunId ||
          op.remoteVersionId !== claim.remoteVersionId)
      ) {
        throw new BridgeError("lease_lost");
      }
      if (claim.remoteRunId) {
        const holder = runs.get(claim.remoteRunId);
        if (holder && holder !== claim.operationKey)
          throw new BridgeError("scope_mismatch", { permanent: true });
        runs.set(claim.remoteRunId, claim.operationKey);
      }
      ops.set(claim.operationKey, structuredClone(claim));
    },
    async release(claim) {
      const op = ops.get(claim.operationKey);
      if (op?.tenantId === claim.tenantId && op.leaseId === claim.leaseId) {
        op.leaseId = null;
        op.leaseUntil = null;
      }
    },
    async supersede(key, tenantId) {
      const op = ops.get(key);
      if (op?.tenantId === tenantId && op.state === "pending") {
        if (op.leaseId && op.leaseUntil > now())
          throw new BridgeError("operation_busy");
        op.state = "superseded";
        op.stagedOutput = null;
      }
    },
    async finish(claim, job, authorize) {
      if (!(await allowed(authorize, job))) return { state: "forbidden" };
      const op = owned(claim);
      if (
        op.tenantId !== job.tenantId ||
        op.planId !== job.planId ||
        op.sourceVersion !== job.sourceVersion
      ) {
        throw new BridgeError("scope_mismatch", { permanent: true });
      }
      const { tenantId, planId, sourceVersion, mode } = op;
      const { state, errorCode, output } = finalResult(
        op,
        sources.get(sourceKey(tenantId, planId)),
      );
      if (state === "written")
        reports.set(op.operationKey, {
          tenantId,
          planId,
          sourceVersion,
          mode,
          output,
        });
      Object.assign(op, { state, errorCode, stagedOutput: null });
      return { state, errorCode };
    },

    operation: (key) => structuredClone(ops.get(key) ?? null),
    reports: () => structuredClone([...reports.values()]),
  };
}
