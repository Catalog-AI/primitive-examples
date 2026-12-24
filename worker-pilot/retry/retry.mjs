// In-memory model of examples/worker-crash.mjs. It runs no workers and stores nothing.
export function replayCrash(mode, steps = 2) {
  if (mode !== "same" && mode !== "changed") throw new TypeError('mode must be "same" or "changed"');
  if (!Number.isInteger(steps) || steps < 0 || steps > 2) throw new RangeError("steps must be 0, 1, or 2");
  const effects = new Map(); // key -> attempt that inserted it
  const attempts = [];
  for (let number = 1; number <= steps; number++) {
    const key = mode === "changed" ? "attempt-" + number : "alice/2026-11/report-1";
    const inserted = !effects.has(key);
    if (inserted) effects.set(key, number);
    // Attempt 1 exits after its commit but before acknowledgement.
    attempts.push({ number, key, inserted, exit: number === 1 ? 42 : 0 });
  }
  return { attempts, keys: [...effects.keys()] };
}

// About 2.4 MB. Call only when the user asks for the file.
export function exportCsv() {
  const csv = ["account,month,row,total_cents"];
  for (let i = 0; i < 100_000; i++) csv.push(`alice,2026-11,${i},${(17 * i) % 997}`);
  return csv.join("\n") + "\n";
}
