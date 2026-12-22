import { operationKey } from "../src/operation.mjs";
import { syntheticPlan } from "./synthetic.mjs";

export const DEMO_JOB = Object.freeze({
  tenantId: "tenant-a",
  planId: "plan-1",
  actorId: "user-1",
  sourceVersion: 1,
});
export const DEMO_OPTIONS = Object.freeze({
  seed: 1,
  skus: 550,
  weeks: 18,
  warehouses: 8,
  passes: 17000,
});

export function demoInput() {
  const { tenantId, planId, sourceVersion } = DEMO_JOB;
  return {
    v: 1,
    operationKey: operationKey(tenantId, planId, sourceVersion),
    ...syntheticPlan(DEMO_OPTIONS),
  };
}
