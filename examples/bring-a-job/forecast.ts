function inRange(n: unknown, min: number, max: number): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;
}

// Simulate 30-day months of demand and count those that exceed the stock.
// Each day sells 0 to 20 units. The same input always gives the same result.
export function forecast(value: unknown) {
  const prototype = value && typeof value === "object" ? Object.getPrototypeOf(value) : undefined;
  if (prototype !== Object.prototype && prototype !== null) {
    throw new Error("Use a plain JSON object with seed, stock and trials.");
  }
  const row = value as Record<string, unknown>;
  if (Reflect.ownKeys(row).length !== 3 ||
      !["seed", "stock", "trials"].every(key => Object.hasOwn(row, key))) {
    throw new Error("Use exactly three fields: seed, stock and trials.");
  }
  const { seed, stock, trials } = row;
  if (!inRange(seed, 1, 2147483646)) throw new Error("Use a whole seed from 1 to 2147483646.");
  if (!inRange(stock, 0, 10000)) throw new Error("Use a whole stock count from 0 to 10000.");
  if (!inRange(trials, 1, 1000000)) throw new Error("Use a whole number of trials from 1 to 1000000.");

  let state = seed;
  let stockouts = 0;
  let totalShortfall = 0;
  for (let trial = 0; trial < trials; trial++) {
    let demand = 0;
    for (let day = 0; day < 30; day++) {
      state = (state * 48271) % 2147483647;
      demand += Math.floor((state * 21) / 2147483647);
    }
    if (demand > stock) {
      stockouts++;
      totalShortfall += demand - stock;
    }
  }
  return { trials, stockouts, totalShortfall };
}
