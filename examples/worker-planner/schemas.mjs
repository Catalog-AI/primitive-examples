import { z } from "zod";

const ms = z.int().min(0).max(86_400_000);
const positiveMs = ms.min(1);
const source = z.enum(["example", "timings"]);
const workers = z.int().min(1).max(64);

export const sizingInput = z.strictObject({
  source: source.describe("Use example for six sample jobs. For timings, supply jobs in order of arrival."),
  deadlineMs: positiveMs.describe("Time allowed from each arrival to completion, including waiting."),
  maxWorkers: workers.describe("Compare every worker count from 1 through this number."),
  jobs: z.array(z.strictObject({
    arrivalMs: ms.describe("Milliseconds from the beginning of the trace."),
    runMs: positiveMs.describe("Worker time in milliseconds, excluding the queue wait."),
  })).min(1).max(128).optional().describe("Required only for timings. Send relative times, no names or job data."),
});

const count = z.int().min(0).max(128);
const duration = z.int().min(0).max(129 * 86_400_000);
const comparison = z.strictObject({
  slots: workers,
  late: count,
  p95WaitMs: duration,
  p95TotalMs: duration,
  maxWaitMs: duration,
  maxTotalMs: duration,
  lastFinishMs: duration,
});

export const sizingResult = z.strictObject({
  source, deadlineMs: positiveMs, maxWorkers: workers,
  count: count.min(1),
  lateEvenWithoutWaiting: count,
  firstOnTimeSlots: workers.nullable(),
  comparisons: z.array(comparison).min(1).max(64),
});

// A host might restore an older or incomplete result. Do not display a partial comparison.
export function readPlan(value) {
  const parsed = sizingResult.safeParse(value);
  if (!parsed.success) return null;
  const plan = parsed.data;
  const { count, comparisons, maxWorkers, deadlineMs, lateEvenWithoutWaiting } = plan;
  if (comparisons.length !== maxWorkers || (plan.source === "example" && count !== 6)) return null;
  for (const [i, c] of comparisons.entries()) {
    if (c.slots !== i + 1 || c.late < lateEvenWithoutWaiting || c.late > count ||
        c.p95WaitMs > c.maxWaitMs || c.p95TotalMs > c.maxTotalMs ||
        c.maxWaitMs >= c.maxTotalMs || c.p95WaitMs >= c.p95TotalMs ||
        c.maxTotalMs > c.lastFinishMs || (c.late > 0) !== (c.maxTotalMs > deadlineMs)) return null;
  }
  const first = comparisons.find(c => c.late === 0)?.slots ?? null;
  return plan.firstOnTimeSlots === first ? plan : null;
}
