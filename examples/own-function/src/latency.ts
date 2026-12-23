import { defineJob } from "@primitivesystemsdev/sdk";
import { buildReport } from "./report.ts";

const MAX_REGION_LENGTH = 100;
const MAX_DURATIONS = 1_000;
const MAX_MS = 3_600_000; // One hour.

// The upper bound also rejects Infinity, and NaN fails both comparisons.
const isMs = (value: unknown): value is number =>
  typeof value === "number" && value >= 0 && value <= MAX_MS;

export default defineJob({
  name: "latency",
  timeoutSeconds: 30,
  maxAttempts: 2,
  input: {
    parse(value: unknown): Parameters<typeof buildReport>[0] {
      if (!value || typeof value !== "object" || Array.isArray(value) ||
          !("region" in value) || !("budgetMs" in value) || !("durationsMs" in value) ||
          Object.keys(value).length !== 3 ||
          typeof value.region !== "string" || !value.region.trim() ||
          value.region.length > MAX_REGION_LENGTH ||
          !isMs(value.budgetMs) ||
          !Array.isArray(value.durationsMs) || !value.durationsMs.length ||
          value.durationsMs.length > MAX_DURATIONS ||
          // Spread first, because every() skips holes in a sparse array.
          ![...value.durationsMs].every(isMs)) {
        // Keep this message fixed so rejected input never reaches an error or log.
        throw new Error("Expected only region (1-100 characters, not blank), budgetMs and 1-1000 durationsMs, with times from 0 to 3600000");
      }
      return { region: value.region, budgetMs: value.budgetMs, durationsMs: value.durationsMs };
    },
  },
  async run(input, { signal }) {
    // buildReport is synchronous, so cancellation cannot interrupt it once it starts.
    signal.throwIfAborted();
    return buildReport(input);
  },
});
