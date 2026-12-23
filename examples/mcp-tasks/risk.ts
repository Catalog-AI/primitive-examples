import { defineJob } from "@primitivesystemsdev/sdk";
import { z } from "zod";

const stock = z.int().min(0).max(600);
const months = 100_000;
export const input = z.strictObject({ stock });
export const report = z.strictObject({
  stock,
  months: z.literal(months),
  shortages: z.int().min(0).max(months),
});

// Every candidate sees the same 30 days of synthetic demand per trial.
export function simulate(stock: number, signal: AbortSignal) {
  let seed = 13;
  let shortages = 0;
  for (let month = 0; month < months; month++) {
    signal.throwIfAborted();
    let demand = 0;
    for (let day = 0; day < 30; day++) {
      seed = (seed * 48271) % 2147483647;
      demand += Math.floor((seed / 2147483647) * 21);
    }
    if (demand > stock) shortages++;
  }
  return { stock, months, shortages };
}

export default defineJob({
  name: "stock-risk",
  input,
  maxAttempts: 1,
  timeoutSeconds: 60,
  async run({ stock }, ctx) {
    return simulate(stock, ctx.signal);
  },
});

// The local worker calls a single-argument function with the saved JSON.
export function runRisk(value: unknown) {
  return simulate(input.parse(value).stock, new AbortController().signal);
}
