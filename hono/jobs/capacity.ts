import { defineJob } from "@primitivesystemsdev/sdk";
import { z } from "zod";

const days = 10_000;
const rate = z.int().min(1).max(100);
export const input = z.strictObject({ perMinute: rate });
export const result = z.strictObject({
  perMinute: rate,
  days: z.literal(days),
  overloadedDays: z.int().min(0).max(days),
  peakBacklog: z.int().min(0).max(1440 * 100),
});

// All candidate rates see the same synthetic arrivals. Each day starts empty.
export function simulate(perMinute: number, signal: AbortSignal) {
  let seed = 817;
  let peakBacklog = 0;
  let overloadedDays = 0;
  for (let day = 0; day < days; day++) {
    signal.throwIfAborted();
    let backlog = 0;
    let peak = 0;
    for (let minute = 0; minute < 1440; minute++) {
      seed = (seed * 48271) % 2147483647;
      const arrivals = Math.floor((seed / 2147483647) * 101);
      backlog = Math.max(0, backlog + arrivals - perMinute);
      peak = Math.max(peak, backlog);
    }
    if (peak > 2 * perMinute) overloadedDays++;
    peakBacklog = Math.max(peakBacklog, peak);
  }
  return { perMinute, days, overloadedDays, peakBacklog };
}

export default defineJob({
  name: "capacity",
  input,
  maxAttempts: 1,
  timeoutSeconds: 120,
  async run({ perMinute }, ctx) {
    return simulate(perMinute, ctx.signal);
  },
});
