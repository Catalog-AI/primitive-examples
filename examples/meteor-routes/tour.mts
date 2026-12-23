type Stop = [number, number];

// Exact shortest round trip on a grid. Stop 0 is the depot.
// Only run this calculation in the worker. Memory grows as O(n * 2^n).
export function plan(stops: Stop[]) {
  if (!Array.isArray(stops) || stops.length < 1 || stops.length > 16 ||
      stops.some(p => !Array.isArray(p) || p.length !== 2 ||
        p.some(x => !Number.isInteger(x) || x < 0 || x > 99))) {
    throw new Error("Expected 1–16 pairs of whole grid coordinates from 0 to 99.");
  }
  const points: Stop[] = [[0, 0], ...stops];
  const distances = points.map(([x, y]) =>
    points.map(([a, b]) => Math.abs(a - x) + Math.abs(b - y)));
  const size = points.length;
  const all = (1 << stops.length) - 1;
  const costs = new Int32Array((all + 1) * size).fill(-1);
  const nextStop = new Uint8Array(costs.length);

  // A bit in remaining marks an unvisited stop. Each subproblem needs
  // only the current stop and that set, regardless of how we got here.
  function cost(from: number, remaining: number): number {
    if (remaining === 0) return distances[from][0];
    const index = remaining * size + from;
    if (costs[index] >= 0) return costs[index];
    let best = Infinity;
    for (let to = 1; to < size; to++) {
      const bit = 1 << (to - 1);
      if (!(remaining & bit)) continue;
      const blocks = distances[from][to] + cost(to, remaining ^ bit);
      if (blocks < best) {
        best = blocks;
        nextStop[index] = to;
      }
    }
    costs[index] = best;
    return best;
  }

  const blocks = cost(0, all);
  const order = [0];
  let current = 0;
  let remaining = all;
  while (remaining) {
    current = nextStop[remaining * size + current];
    order.push(current);
    remaining ^= 1 << (current - 1);
  }
  order.push(0);
  const original = distances.reduce((sum, row, i) => sum + row[(i + 1) % size], 0);
  return { original, blocks, order };
}
