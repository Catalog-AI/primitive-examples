// Pure adapter for one export request. No file access, environment, database
// connection, analytics or network. Keep owner scoping in the source query.
function requireShape(ok) {
  if (!ok)
    throw new TypeError(
      "Check the operation, attempt IDs, durable receipts and destination records.",
    );
}

function id(value) {
  requireShape(
    typeof value === "string" && value.length <= 512 && value.trim().length > 0,
  );
  return value;
}

export function retryTrace(input) {
  requireShape(input && typeof input === "object");
  const { operation, attempts, receipts, records, reconciled = false } = input;
  id(operation);
  requireShape(
    Array.isArray(attempts) && attempts.length >= 1 && attempts.length <= 100,
  );
  requireShape(Array.isArray(receipts) && receipts.length <= 512);
  requireShape(Array.isArray(records) && records.length <= 512);
  requireShape(typeof reconciled === "boolean");
  const workers = new Map();
  const traceAttempts = Array.from(attempts, (row, index) => {
    requireShape(row?.operation === operation && !workers.has(id(row.id)));
    const code = row.exitCode;
    requireShape(
      code === null || (Number.isInteger(code) && code >= 0 && code <= 255),
    );
    const attemptId = "a" + (index + 1);
    workers.set(row.id, attemptId);
    return { id: attemptId, exitCode: code };
  });
  const saved = new Set();
  for (const row of records) {
    requireShape(row?.operation === operation && !saved.has(id(row.id)));
    saved.add(row.id);
  }
  const events = [];
  const seen = new Set();
  const recorded = new Set();
  const commits = new Set();
  let repeated = false;
  const labels = new Map();
  for (const row of receipts) {
    requireShape(row?.operation === operation && !seen.has(id(row.id)));
    seen.add(row.id);
    const attemptId = workers.get(row.attemptId);
    requireShape(attemptId && ["committed", "suppressed"].includes(row.type));
    recorded.add(row.attemptId);
    const key = id(row.recordId);
    if (row.type === "committed") {
      if (commits.has(key)) repeated = true;
      commits.add(key);
    }
    if (!labels.has(key)) labels.set(key, "r" + (labels.size + 1));
    events.push({
      id: "e" + seen.size,
      attemptId,
      type: row.type,
      recordId: labels.get(key),
    });
  }
  // A file digest, a zero exit, or two equal IDs cannot establish coverage.
  // Never make up a write receipt just because a record exists.
  const missing = [];
  if (!reconciled) missing.push("reconciliation");
  if (repeated) missing.push("repeated_commit");
  if (recorded.size !== workers.size) missing.push("attempt_receipt");
  if ([...saved].some((key) => !commits.has(key)))
    missing.push("unmatched_record");
  if ([...labels.keys()].some((key) => !saved.has(key)))
    missing.push("destination_record");
  return {
    schemaVersion: 1,
    runId: "run_1",
    effect: "export.committed",
    coverage: missing.length
      ? events.length
        ? "partial"
        : "none"
      : "complete",
    missing,
    attempts: traceAttempts,
    events,
  };
}
