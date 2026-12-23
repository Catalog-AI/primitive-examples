type Samples = {
  region: string;
  budgetMs: number;
  durationsMs: readonly number[];
};

export function buildReport({ region, budgetMs, durationsMs }: Samples) {
  const validMs = (ms: number) => Number.isFinite(ms) && ms >= 0;
  if (typeof region !== "string" || !region.trim() || !validMs(budgetMs) ||
      !Array.isArray(durationsMs) || !durationsMs.length || !durationsMs.every(validMs)) {
    throw new Error("Expected a region, a latency budget and at least one nonnegative duration.");
  }

  const sorted = durationsMs.toSorted((a, b) => a - b);
  return {
    region,
    requests: sorted.length,
    p95Ms: sorted[Math.ceil(95 * sorted.length / 100) - 1],
    overBudget: sorted.filter(ms => ms > budgetMs).length,
  };
}
