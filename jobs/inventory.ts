import { defineJob } from "@primitivesystems/sdk";
import { z } from "zod";

export const parameters = z.object({
  seed: z.number().int().min(1).max(2147483646),
  stock: z.number().int().min(0).max(10000),
  trials: z.number().int().min(1).max(1000000),
});

// Both report formats consume the same deterministic stream of monthly demand.
export function* months(
  { seed, trials }: z.infer<typeof parameters>,
  signal: AbortSignal,
) {
  let state = seed;
  for (let trial = 0; trial < trials; trial++) {
    if (trial % 10000 === 0) signal.throwIfAborted();
    let demand = 0;
    for (let day = 0; day < 30; day++) {
      state = (state * 48271) % 2147483647;
      demand += Math.floor((state * 21) / 2147483647);
    }
    yield demand;
  }
}

export default defineJob({
  name: "inventory",
  input: parameters,
  timeoutSeconds: 120,
  maxAttempts: 2,
  async run(input, ctx) {
    let stockouts = 0,
      totalShortfall = 0;
    for (const demand of months(input, ctx.signal)) {
      if (demand > input.stock) {
        stockouts++;
        totalShortfall += demand - input.stock;
      }
    }
    await ctx.progress(100, "Simulation complete");
    return { trials: input.trials, stockouts, totalShortfall };
  },
});
