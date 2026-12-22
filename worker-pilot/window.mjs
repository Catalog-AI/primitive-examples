// Check necessary capacity on one shared worker. Each row must fit wholly
// between its earliest possible release and its hard deadline.
export const MAX_ROWS = 1000;
export const MAX_MS = 2 ** 40; // Even the largest sum is below 2 ** 53.
export const MAX_INPUT_BYTES = 256 * 1024;
const fields = ["readyMs", "dueMs", "workMs"];

function validate(row, index) {
  if (
    row &&
    typeof row === "object" &&
    !Array.isArray(row) &&
    Object.keys(row).length === fields.length &&
    fields.every((key) => {
      const n = Object.getOwnPropertyDescriptor(row, key)?.value;
      return Number.isSafeInteger(n) && n >= 0 && n <= MAX_MS;
    }) &&
    row.dueMs > row.readyMs &&
    row.workMs > 0
  )
    return row;
  throw new RangeError("Check readyMs, dueMs and workMs at index " + index);
}

export function findOverloadWindow(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_ROWS)
    throw new RangeError("Expected 1 to 1000 jobs");
  const byDeadline = Array.from(rows, validate).sort(
    (a, b) => a.dueMs - b.dueMs,
  );
  const starts = [...new Set(byDeadline.map((row) => row.readyMs))].sort(
    (a, b) => a - b,
  );
  let worst = null;
  let minSlotsLowerBound = 0;
  let slotWindow = null;
  let intervalsChecked = 0;

  // Any window containing jobs can shrink to their earliest ready time
  // and latest deadline. Sweep deadlines once per distinct start. O(n²).
  for (const startMs of starts) {
    let requiredMs = 0,
      rowsInside = 0;
    for (let i = 0; i < byDeadline.length;) {
      const endMs = byDeadline[i].dueMs;
      const previous = rowsInside;
      do {
        const row = byDeadline[i++];
        if (row.readyMs >= startMs) {
          requiredMs += row.workMs;
          rowsInside++;
        }
      } while (byDeadline[i]?.dueMs === endMs);
      if (rowsInside === previous) continue;
      intervalsChecked++;
      const lengthMs = endMs - startMs;
      const excessMs = requiredMs - lengthMs;
      // Ties keep the earliest start, then earliest end.
      if (!worst || excessMs > worst.excessMs)
        worst = { startMs, endMs, lengthMs, requiredMs, excessMs, rowsInside };
      const remainder = requiredMs % lengthMs;
      const needed = (requiredMs - remainder) / lengthMs + (remainder ? 1 : 0);
      if (needed > minSlotsLowerBound) {
        minSlotsLowerBound = needed;
        slotWindow = { startMs, endMs };
      }
    }
  }
  return {
    verdict: worst.excessMs > 0 ? "overloaded" : "inconclusive",
    rows: rows.length,
    intervalsChecked,
    worst,
    minSlotsLowerBound,
    slotWindow,
    rowsLongerThanOwnWindow: byDeadline.filter(
      (row) => row.workMs > row.dueMs - row.readyMs,
    ).length,
  };
}

export function analyzeJsonText(text) {
  if (typeof text !== "string" || Buffer.byteLength(text) > MAX_INPUT_BYTES)
    throw new RangeError("input missing or too large");
  let rows;
  try {
    rows = JSON.parse(text);
  } catch {
    throw new RangeError("input is not valid JSON");
  }
  const report = findOverloadWindow(rows);
  // Only fixed field names and plain unsigned integers are allowed. Once
  // shape is known, this also catches duplicate keys and rounded decimals.
  if (JSON.stringify(rows) !== text.replace(/[ \r\t\n]/g, ""))
    throw new RangeError(
      "Use each field once, literal field names and plain whole numbers",
    );
  return report;
}

if (import.meta.main) {
  try {
    if (process.argv.length !== 2)
      throw new RangeError("Use node window.mjs < jobs.json");
    let size = 0;
    const chunks = [];
    for await (const chunk of process.stdin) {
      size += chunk.length;
      if (size > MAX_INPUT_BYTES) throw new RangeError("input too large");
      chunks.push(chunk);
    }
    const report = analyzeJsonText(Buffer.concat(chunks).toString("utf8"));
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.verdict === "overloaded" ? 3 : 0;
  } catch (error) {
    console.error(
      error instanceof RangeError ? error.message : "Cannot read jobs",
    );
    process.exitCode = 2;
  }
}
