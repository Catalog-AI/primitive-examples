import { defineJob, PermanentError } from "@primitivesystems/sdk";
import { z } from "zod";
import {
  AuditError,
  comparePrices,
  currencies,
  measureInput,
  pricesCsv,
} from "./lib/price-audit.ts";

// For small, reviewed, non-sensitive snapshots only. Large files stay local.
export default defineJob({
  name: "price-audit",
  timeoutSeconds: 30,
  maxAttempts: 2,
  input: z.strictObject({
    catalog: z.string().min(1),
    feed: z.string().min(1),
    currency: z.enum(currencies),
  }),
  async run(input, ctx) {
    if (!measureInput(input).fits)
      throw new PermanentError(
        "Use the local comparison for inputs over 256 KiB.",
      );
    ctx.signal.throwIfAborted();
    let result: ReturnType<typeof comparePrices>;
    try {
      result = comparePrices(input);
    } catch (error) {
      if (error instanceof AuditError) throw new PermanentError(error.message);
      throw error;
    }
    const { summary, changes } = result;
    if (summary.review)
      throw new PermanentError(
        "Resolve uncertain rows with the local price audit. No report was published.",
      );
    await ctx.progress(80, "Compared base prices");
    const file = await ctx.artifacts.put(
      "feed-audit.csv",
      pricesCsv(changes),
      "text/csv",
    );
    const receipt = await ctx.artifacts.commit(file.id);
    return {
      currency: input.currency,
      compared: summary.compared,
      changed: summary.changed,
      artifactId: file.id,
      receipt: receipt.id,
    };
  },
});
