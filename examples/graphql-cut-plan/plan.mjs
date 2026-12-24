// Find a minimum number of equal-length bars, ignoring saw width.
// The search grows quickly. The resolver caps the list at twelve pieces.
export function plan({ length, cuts }) {
  if (!Number.isInteger(length) || length < 1 || length > 1_000_000 ||
      !Array.isArray(cuts) || cuts.length < 1 || cuts.length > 12 ||
      Array.from(cuts).some(n => !Number.isInteger(n) || n < 1 || n > length)) {
    throw new Error("Expected 1 to 12 whole pieces that each fit on a bar.");
  }
  const pieces = cuts.toSorted((a, b) => b - a);
  const bars = [];
  let best = pieces.map(piece => [piece]);

  function place(i) {
    if (bars.length >= best.length) return;
    if (i === pieces.length) {
      best = bars.map(bar => [...bar]);
      return;
    }
    const piece = pieces[i];
    const tried = new Set();
    for (const bar of bars) {
      const free = length - bar.reduce((sum, n) => sum + n, 0);
      if (free < piece || tried.has(free)) continue;
      tried.add(free);
      bar.push(piece);
      place(i + 1);
      bar.pop();
    }
    bars.push([piece]);
    place(i + 1);
    bars.pop();
  }

  place(0);
  return best;
}
