import { syntheticPlan } from "./sim/synthetic.mjs";

export const shapes = {
  light: { skus: 120, weeks: 4, warehouses: 4, passes: 40 },
  regular: { skus: 500, weeks: 12, warehouses: 8, passes: 17000 },
};

export const modes = ["fresh", "sandbox", "child", "piscina", "elastic"];
export const idleTimeout = 600;
const bursts = [
  ["first", [20]],
  ["warm", [20]],
  ["brief", [20]],
  ["idle", [20]],
  ["burst", [20, 21, 22, 23]],
];

// Same calculation input across the four single requests, distinct BullMQ job IDs.
export function requests(shape) {
  let id = 0;
  return bursts.map(([phase, seeds]) => ({
    phase,
    jobs: seeds.map((seed) => ({
      name: "allocate",
      opts: { jobId: "plan-" + ++id },
      data: {
        v: 1,
        operationKey: "qb-v1-" + Buffer.from(shape + seed).toString("hex").padEnd(48, "0"),
        ...syntheticPlan({ ...shapes[shape], seed }),
      },
    })),
  }));
}
