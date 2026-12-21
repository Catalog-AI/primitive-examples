// Deterministic synthetic plans. No customer data.

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Returns the plan part of a source row: { weeks, passes, warehouses, skus }. */
export function syntheticPlan({
  seed = 1,
  skus = 12,
  weeks = 4,
  warehouses = 3,
  passes = 3,
} = {}) {
  const r = rng(seed);
  const ws = Array.from({ length: warehouses }, (_, j) => ({
    id: `WH-${j + 1}`,
    capacity: 0,
  }));
  const list = Array.from({ length: skus }, (_, i) => ({
    id: `SKU-${String(i + 1).padStart(5, "0")}`,
    priority: 1 + Math.floor(r() * 100),
    demand: Array.from({ length: weeks }, () => Math.floor(r() * 900)),
  }));
  // Capacity covers roughly 85% of average weekly demand, so allocation is constrained.
  const weekly =
    list.reduce((sum, s) => sum + s.demand.reduce((a, b) => a + b, 0), 0) /
    weeks;
  for (const w of ws) w.capacity = Math.floor((weekly * 0.85) / warehouses);
  return { weeks, passes, warehouses: ws, skus: list };
}

// Fixed CPU stress preset, not a claim about representative production runtime.
export const FULL_SCALE = Object.freeze({
  seed: 7,
  skus: 1000,
  weeks: 26,
  warehouses: 8,
  passes: 80_000,
});
