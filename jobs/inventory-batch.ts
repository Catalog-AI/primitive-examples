import { defineJob } from "@primitivesystems/sdk";
import { z } from "zod";
import inventory, { parameters } from "./inventory.ts";

const row = parameters.strict().extend({
  trials: z.number().int().min(1).max(100000),
});

// Keep branch names and the mapping from array position to branch in the app.
export default defineJob({
  name: "inventory-batch",
  input: z.strictObject({ inputs: z.array(row).min(1).max(120) }),
  timeoutSeconds: 120,
  maxAttempts: 2,
  async run({ inputs }, ctx) {
    const rows = [];
    let progress = 0;
    for (const [index, input] of inputs.entries()) {
      ctx.signal.throwIfAborted();
      const result = await inventory.run(input, {
        ...ctx,
        // Each simulation reports 100%. Report progress for the whole batch instead.
        progress: async () => {},
      });
      rows.push({ index, seed: input.seed, stock: input.stock, ...result });
      const percent = Math.floor((10 * rows.length) / inputs.length) * 10;
      if (percent > progress) {
        progress = percent;
        await ctx.progress(percent, "Simulating inventory");
      }
    }
    return { rows };
  },
});
