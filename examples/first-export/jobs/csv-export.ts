import { defineJob } from "@primitivesystemsdev/sdk";

const ROWS = 100_000;
const CHUNK_ROWS = 2_000; // About 48 KB of CSV.

// Use the same synthetic rows as worker.mjs. "alice" is a fixed fixture label.
async function* buildCsv(month: string, signal: AbortSignal) {
  let chunk = "account,month,row,total_cents\n";
  for (let start = 0; start < ROWS; start += CHUNK_ROWS) {
    // Give the event loop a turn so a pending cancellation can arrive.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    signal.throwIfAborted();
    const end = Math.min(start + CHUNK_ROWS, ROWS);
    for (let row = start; row < end; row++) {
      chunk += `alice,${month},${row},${(17 * row) % 997}\n`;
    }
    yield chunk;
    chunk = "";
  }
}

export default defineJob({
  name: "csv-export",
  timeoutSeconds: 120,
  maxAttempts: 2,
  input: {
    parse(value: unknown): { month: string } {
      if (!value || typeof value !== "object" || Array.isArray(value) ||
          !("month" in value) || Object.keys(value).length !== 1 ||
          typeof value.month !== "string" ||
          !/^\d{4}-(0[1-9]|1[0-2])$/.test(value.month)) {
        throw new Error("Expected only month, as YYYY-MM");
      }
      return { month: value.month };
    },
  },
  async run({ month }, ctx) {
    const file = await ctx.artifacts.put("export.csv", buildCsv(month, ctx.signal), "text/csv");
    return { artifactId: file.id };
  },
});
