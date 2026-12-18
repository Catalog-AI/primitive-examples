import { defineJob } from "@primitivesystems/sdk";
import inventory from "./inventory.ts";

// The same seed and stock give the same bytes across attempts.
export default defineJob({
  name: "inventory-report",
  input: inventory.input,
  timeoutSeconds: 1800,
  maxAttempts: 2,
  async run(input, ctx) {
    const { stockouts, totalShortfall } = await inventory.run(input, {
      ...ctx,
      progress: () => ctx.progress(90, "Simulation complete"),
    });
    const row = [input.stock, input.trials, stockouts, totalShortfall].join(
      ",",
    );
    const file = await ctx.artifacts.put(
      "inventory.csv",
      "stock,trials,stockouts,total_shortfall\n" + row + "\n",
      "text/csv",
    );
    await ctx.progress(100, "Report ready");
    return { artifactId: file.id };
  },
});
