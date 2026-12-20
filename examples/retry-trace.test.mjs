import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { retryTrace } from "./retry-trace.mjs";

test("the guide's local example produces a sanitized trace", () => {
  const page = readFileSync(
    new URL("../docs/retry-trace.md", import.meta.url),
    "utf8",
  );
  const inline = page
    .split("node --input-type=module <<'JS'\n")[1]
    .split("\nJS\n")[0];
  const output = execFileSync(process.execPath, ["--input-type=module"], {
    cwd: new URL("../", import.meta.url),
    env: {},
    input: inline,
    encoding: "utf8",
    timeout: 5000,
  });
  const trace = JSON.parse(output);
  assert.equal(trace.coverage, "complete");
  assert.deepEqual(
    trace.events.map((e) => [e.type, e.recordId]),
    [
      ["committed", "r1"],
      ["suppressed", "r1"],
    ],
  );
  assert.doesNotMatch(output, /shop-7|export-23|write-9|tx1|tx2/);
});

function example() {
  const operation = "private://alice/acme/2026/receipt-14";
  return {
    operation,
    reconciled: true,
    attempts: [
      { operation, id: "worker-α", exitCode: 42 },
      { operation, id: "worker-β", exitCode: 0 },
    ],
    records: [{ operation, id: "sensitive/row", csv: "DO NOT COPY" }],
    receipts: [
      {
        operation,
        id: "first",
        attemptId: "worker-α",
        type: "committed",
        recordId: "sensitive/row",
      },
      {
        operation,
        id: "second",
        attemptId: "worker-β",
        type: "suppressed",
        recordId: "sensitive/row",
      },
    ],
  };
}

test("emit only anonymous labels, fixed effect, outcomes and exit codes", () => {
  const input = example(),
    saved = structuredClone(input);
  assert.deepEqual(retryTrace(input), {
    schemaVersion: 1,
    runId: "run_1",
    effect: "export.committed",
    coverage: "complete",
    missing: [],
    attempts: [
      { id: "a1", exitCode: 42 },
      { id: "a2", exitCode: 0 },
    ],
    events: [
      { id: "e1", attemptId: "a1", type: "committed", recordId: "r1" },
      { id: "e2", attemptId: "a2", type: "suppressed", recordId: "r1" },
    ],
  });
  assert.deepEqual(input, saved);
});

test("join out-of-order receipts to attempts, preserving distinct destination IDs", () => {
  const input = example();
  input.records.push({ operation: input.operation, id: "__proto__" });
  Object.assign(input.receipts[1], {
    type: "committed",
    recordId: "__proto__",
  });
  input.receipts.reverse();
  input.attempts[0].exitCode = null;
  const trace = retryTrace(input);
  assert.equal(trace.coverage, "complete");
  assert.equal(trace.attempts[0].exitCode, null);
  assert.deepEqual(
    trace.events.map((e) => [e.attemptId, e.recordId, e.type]),
    [
      ["a2", "r1", "committed"],
      ["a1", "r2", "committed"],
    ],
  );
});

test("do not infer receipts from records, exits or a completeness claim", () => {
  const input = example();
  input.receipts = [];
  const trace = retryTrace(input);
  assert.equal(trace.coverage, "none");
  assert.deepEqual(trace.events, []);
  assert.deepEqual(trace.missing, ["attempt_receipt", "unmatched_record"]);
});

test("unreconciled, ambiguous and incomplete histories stay partial", () => {
  for (const [change, gap] of [
    [(x) => delete x.reconciled, "reconciliation"],
    [(x) => (x.reconciled = false), "reconciliation"],
    [(x) => x.receipts.pop(), "attempt_receipt"],
    [(x) => x.receipts.shift(), "unmatched_record"],
    [
      (x) => x.records.push({ operation: x.operation, id: "other" }),
      "unmatched_record",
    ],
    [(x) => x.records.pop(), "destination_record"],
    [(x) => (x.receipts[1].recordId = "unknown"), "destination_record"],
    [(x) => (x.receipts[1].type = "committed"), "repeated_commit"],
  ]) {
    const input = example();
    change(input);
    const trace = retryTrace(input);
    assert.equal(trace.coverage, "partial", gap);
    assert.ok(trace.missing.includes(gap), gap);
  }
});

test("reject mixed scopes, ambiguous IDs and malformed rows without echoing the input", () => {
  const edits = [
    (x) => (x.operation = ""),
    (x) => (x.operation = null),
    (x) => (x.reconciled = "true"),
    (x) => (x.attempts = []),
    (x) => (x.attempts.length = 101),
    (x) => (x.receipts.length = 513),
    (x) => (x.records.length = 513),
    (x) => (x.attempts[0].exitCode = -1),
    (x) => (x.attempts[0].exitCode = 256),
    (x) => (x.attempts[0].exitCode = "0"),
    (x) => (x.attempts[0].exitCode = 0.1),
    (x) => delete x.attempts[0].exitCode,
    (x) => (x.receipts[0].attemptId = "absent"),
    (x) => (x.receipts[0].type = "event"),
    (x) => (x.receipts[0].recordId = null),
    (x) => (x.receipts[0].recordId = 10),
    ...["attempts", "receipts", "records"].flatMap((key) => [
      (x) => (x[key] = null),
      (x) => (x[key][0] = null),
      (x) => (x[key][0].operation = "another"),
      (x) => x[key].push({ ...x[key][0] }),
      (x) => (x[key][0].id = "  "),
      (x) => (x[key][0].id = "a".repeat(513)),
      (x) => delete x[key][0],
    ]),
  ];
  for (const edit of edits) {
    const input = example();
    edit(input);
    assert.throws(() => retryTrace(input), {
      name: "TypeError",
      message:
        "Check the operation, attempt IDs, durable receipts and destination records.",
    });
  }
});

test("the largest supported trace fits the inspector input limit", () => {
  const { operation } = example();
  const attempts = Array.from({ length: 100 }, (_, i) => ({
    operation,
    id: String(i),
    exitCode: 0,
  }));
  const records = Array.from({ length: 512 }, (_, i) => ({
    operation,
    id: String(i),
  }));
  const receipts = records.map(({ id }, i) => ({
    operation,
    id,
    attemptId: String(i % 100),
    type: "committed",
    recordId: id,
  }));
  const trace = retryTrace({
    operation,
    attempts,
    records,
    receipts,
    reconciled: true,
  });
  assert.equal(trace.coverage, "complete");
  assert.ok(Buffer.byteLength(JSON.stringify(trace, null, 2)) <= 256 * 1024);
});
