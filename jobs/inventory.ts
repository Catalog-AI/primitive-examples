import { defineJob } from "@primitivesystems/sdk";
import { z } from "zod";

// Reproducible 30-day stock-out estimate. One aggregate, no database or CSV.
export default defineJob({
  name: "inventory",
  input: z.object({
    seed: z.number().int().min(1).max(2147483646),
    stock: z.number().int().min(0).max(10000),
    trials: z.number().int().min(1).max(1000000),
  }),
  timeoutSeconds: 120,
  maxAttempts: 2,
  async run({ seed, stock, trials }, ctx) {
    let state = seed,
      stockouts = 0,
      totalShortfall = 0;
    for (let trial = 0; trial < trials; trial++) {
      if (trial % 10000 === 0) ctx.signal.throwIfAborted();
      let demand = 0;
      for (let day = 0; day < 30; day++) {
        state = (state * 48271) % 2147483647;
        demand += Math.floor((state * 21) / 2147483647);
      }
      if (demand > stock) {
        stockouts++;
        totalShortfall += demand - stock;
      }
    }
    await ctx.progress(100, "Simulation complete");
    return { trials, stockouts, totalShortfall };
  },
});
