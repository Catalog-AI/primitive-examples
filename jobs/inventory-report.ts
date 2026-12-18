import { defineJob } from "@primitivesystems/sdk";
import { z } from "zod";
import inventory, { months, parameters } from "./inventory.ts";

// Stream batches of numeric rows. Even a million trials fit the file budget.
async function* breakdown(
  input: z.infer<typeof parameters>,
  signal: AbortSignal,
) {
  yield "trial,stock,demand,filled,shortfall,remaining\n";
  const { stock } = input;
  let trial = 0;
  const rows: string[] = [];
  for (const demand of months(input, signal)) {
    const filled = Math.min(stock, demand);
    rows.push(
      [++trial, stock, demand, filled, demand - filled, stock - filled].join(
        ",",
      ) + "\n",
    );
    if (rows.length === 1000) {
      signal.throwIfAborted();
      yield rows.join("");
      rows.length = 0;
    }
  }
  if (rows.length) yield rows.join("");
}

export default defineJob({
  name: "inventory-report",
  input: parameters.extend({ monthly: z.boolean().optional() }),
  timeoutSeconds: 1800,
  maxAttempts: 2,
  async run(input, ctx) {
    let body: string | AsyncIterable<string>;
    if (input.monthly) {
      body = breakdown(input, ctx.signal);
    } else {
      const { stockouts, totalShortfall } = await inventory.run(input, {
        ...ctx,
        progress: () => ctx.progress(90, "Simulation complete"),
      });
      const row = [input.stock, input.trials, stockouts, totalShortfall].join(
        ",",
      );
      body = "stock,trials,stockouts,total_shortfall\n" + row + "\n";
    }
    const file = await ctx.artifacts.put("inventory.csv", body, "text/csv");
    await ctx.progress(100, "Report ready");
    return { artifactId: file.id };
  },
});
