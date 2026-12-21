import { z } from "zod";

export const snapshot = z.strictObject({
  seed: z.int().min(1).max(0xffffffff),
  units: z.array(z.int().min(0).max(10_000)).length(28),
});
export type Snapshot = z.infer<typeof snapshot>;

export const result = z
  .strictObject({
    seed: z.int().min(1).max(0xffffffff),
    p50: z.int().min(0).max(280_000),
    p90: z.int().min(0).max(280_000),
  })
  .refine(({ p50, p90 }) => p50 <= p90);
export type Result = z.infer<typeof result>;

// Keep this pure and self-contained. The local worker runs this same function.
// Sample each weekday from the previous four matching weekdays.
export function forecast({ seed, units }: Snapshot): Result {
  let state = seed;
  const totals = new Uint32Array(250_000);
  for (let i = 0; i < totals.length; i++) {
    let sum = 0;
    for (let day = 0; day < 28; day++) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      sum += units[(state >>> 30) * 7 + (day % 7)];
    }
    totals[i] = sum;
  }
  totals.sort();
  return { seed, p50: totals[124_999], p90: totals[224_999] };
}
