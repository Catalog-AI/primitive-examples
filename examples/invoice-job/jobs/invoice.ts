import { defineJob } from "@primitivesystemsdev/sdk";
import { buildReport } from "./report.ts";

// The largest possible total is 100 billion cents, well within the safe integer range.
const MAX_AMOUNTS = 1_000;
const MAX_CENTS = 100_000_000;

const isCents = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= MAX_CENTS;

export default defineJob({
  name: "invoice",
  timeoutSeconds: 30,
  maxAttempts: 2,
  input: {
    parse(value: unknown): { cents: Parameters<typeof buildReport>[0] } {
      if (!value || typeof value !== "object" || Array.isArray(value) ||
          !("cents" in value) || Object.keys(value).length !== 1 ||
          !Array.isArray(value.cents) || !value.cents.length ||
          value.cents.length > MAX_AMOUNTS ||
          // Spread first, because every() skips holes in a sparse array.
          ![...value.cents].every(isCents)) {
        // Keep this message fixed so rejected input never reaches an error or log.
        throw new Error("Expected only cents, with 1-1000 whole amounts from 0 to 100000000");
      }
      return { cents: value.cents };
    },
  },
  async run(input, { signal }) {
    // buildReport is synchronous, so cancellation cannot interrupt it once it starts.
    signal.throwIfAborted();
    return buildReport(input.cents);
  },
});
