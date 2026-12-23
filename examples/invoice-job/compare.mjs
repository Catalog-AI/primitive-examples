// For an unedited --init --example only. Read its receipt before loading the job.
import assert from "node:assert/strict";
import { hash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const app = join(import.meta.dirname, "../invoice-worker");
const jobs = join(import.meta.dirname, "jobs");
const read = (root, file) => readFileSync(join(root, file));

function savedInvoice() {
  const config = JSON.parse(read(app, "first-job/job.json"));
  const source = read(app, "report.mts");
  assert(config.spec === "./report.mts#buildReport" && config.sha256 === hash("sha256", source),
    "Restore the original report.mts and job.json.");
  assert(read(jobs, "report.ts").equals(source), "Copy report.mts to jobs/report.ts unchanged.");

  const db = new DatabaseSync(join(app, "first-job/requests.sqlite"), { readOnly: true });
  try {
    const row = db.prepare("SELECT binding, input, result, sha256 FROM requests WHERE id = ?").get("demo-1");
    assert(row && row.binding === JSON.stringify(config), "Use the queue that saved demo-1 for this function.");
    assert(row.input === "[50, 75, 125]\n" && read(app, "sample.json").equals(Buffer.from(row.input)),
      "Use the original sample.json, including its final newline.");
    assert(row.result === '{"count":3,"total":250}' && hash("sha256", row.result) === row.sha256,
      "Check that demo-1 succeeded and its receipt is intact.");
    return row;
  } finally {
    db.close();
  }
}

const saved = savedInvoice();
const { default: job } = await import("./jobs/invoice.ts");
const manifest = JSON.parse(read(jobs, "invoice.json"));
const { name, timeoutSeconds, maxAttempts } = job;
assert(name === "invoice" && timeoutSeconds === 30 && maxAttempts === 2, "Check the invoice job settings.");
assert.deepEqual(manifest, {
  name, timeoutSeconds, maxAttempts,
  inputSchema: {
    type: "object", required: ["cents"], additionalProperties: false,
    properties: {
      cents: {
        type: "array", minItems: 1, maxItems: 1000,
        items: { type: "integer", minimum: 0, maximum: 100000000 },
      },
    },
  },
});

const unexpected = () => assert.fail("The job should only return a value.");
function run(input, signal = new AbortController().signal) {
  const parsed = job.input.parse(structuredClone(input));
  assert.deepEqual(parsed, input);
  return job.run(parsed, {
    runId: "run_local", attemptId: "attempt_local", attempt: 1, signal,
    log: unexpected, progress: unexpected, artifacts: { put: unexpected, commit: unexpected },
  });
}

// Check both ends of the manifest's range and the job's cancellation boundary.
assert.deepEqual(await run({ cents: [0] }), { count: 1, total: 0 });
assert.deepEqual(await run({ cents: Array(1000).fill(100000000) }), { count: 1000, total: 100000000000 });
for (const value of [null, [1], {}, { cents: [1], extra: true }, { cents: [] }, { cents: Array(1001).fill(1) },
  { cents: [-1] }, { cents: [0.5] }, { cents: ["1"] }, { cents: [100000001] }]) {
  assert.throws(() => job.input.parse(value), /Expected only cents/);
}

const input = { cents: JSON.parse(saved.input) };
await assert.rejects(() => run(input, AbortSignal.abort()), { name: "AbortError" });
const result = JSON.stringify(await run(input));
assert(result === saved.result, "The SDK job returned different JSON from demo-1.");
console.log(JSON.stringify({
  mode: "local", matchesSavedResult: true, bytes: Buffer.byteLength(result), sha256: saved.sha256,
}));
