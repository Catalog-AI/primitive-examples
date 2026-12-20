const summary = "stock,trials,stockouts,total_shortfall\n";
const monthly = "trial,stock,demand,filled,shortfall,remaining\n";
const maxDemand = 30 * 20; // The inventory job simulates 0–20 units per day.

// This job writes a fixed ASCII header and unsigned decimal cells with LF.
// Validate the bounded buffer in place, without building a second table.
export function validateInventory(
  bytes: Uint8Array,
  report: { monthly: boolean; stock: number; trials: number },
) {
  function requireValid(ok: boolean) {
    if (!ok) throw Error("Unexpected inventory report");
  }
  const { stock, trials } = report;
  const header = report.monthly ? monthly : summary;
  let offset = 0;
  for (const letter of header)
    requireValid(bytes[offset++] === letter.charCodeAt(0));

  function cell(max: number, last = false) {
    const start = offset;
    let value = 0;
    while (bytes[offset] >= 48 && bytes[offset] <= 57) {
      value = value * 10 + bytes[offset++] - 48;
      requireValid(value <= max);
    }
    requireValid(
      offset > start && (offset === start + 1 || bytes[start] !== 48),
    );
    requireValid(bytes[offset++] === (last ? 10 : 44)); // LF or comma
    return value;
  }

  if (report.monthly) {
    for (let trial = 1; trial <= trials; trial++) {
      requireValid(cell(trials) === trial);
      requireValid(cell(stock) === stock);
      const demand = cell(maxDemand);
      const filled = Math.min(stock, demand);
      requireValid(cell(stock) === filled);
      requireValid(cell(demand) === demand - filled);
      requireValid(cell(stock, true) === stock - filled);
    }
  } else {
    requireValid(cell(stock) === stock);
    requireValid(cell(trials) === trials);
    const stockouts = cell(trials);
    // Each month with a shortage contributes at least one missing unit.
    const total = cell(stockouts * Math.max(0, maxDemand - stock), true);
    requireValid(total >= stockouts);
  }
  requireValid(offset === bytes.length);
}
