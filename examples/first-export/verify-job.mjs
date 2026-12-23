// Node 24, after installing the SDK. Calls the job in this process with an
// in-memory artifact sink. Nothing is submitted, uploaded or deployed, so this
// does not test hosted behavior.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import job from "./jobs/csv-export.ts";
import manifest from "./jobs/csv-export.json" with { type: "json" };

const BYTES = 2377880;
const SHA256 = "0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e";

// A fresh sink per call. It offers only what the job may use, so a receipt
// commit would throw. A file is saved only once its stream completes.
async function runLocally(month, { signal = new AbortController().signal, onChunk } = {}) {
  const files = [];
  const chunks = [];
  const artifacts = {
    async put(name, body, type) {
      for await (const chunk of body) {
        chunks.push(Buffer.from(chunk));
        onChunk?.(chunks.length);
      }
      const id = `local-${files.length + 1}`;
      files.push({ id, name, type, bytes: Buffer.concat(chunks) });
      return { id };
    },
  };
  const run = async () => job.run(job.input.parse({ month }), { signal, artifacts });
  const [outcome] = await Promise.allSettled([run()]);
  return { outcome, files, chunks };
}

function onlyFile({ outcome, files }) {
  assert.equal(outcome.status, "fulfilled", String(outcome.reason));
  assert.equal(files.length, 1);
  const [{ id, name, type, bytes }] = files;
  assert.deepEqual(outcome.value, { artifactId: id });
  assert.deepEqual({ name, type }, { name: "export.csv", type: "text/csv" });
  return bytes;
}

function assertKnownCsv(bytes) {
  assert.equal(bytes.length, BYTES);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), SHA256);
}

test("manifest and job settings agree", () => {
  for (const key of ["name", "timeoutSeconds", "maxAttempts"]) assert.equal(job[key], manifest[key]);
});

test("local run streams the exact known CSV, and other months change only the month", async () => {
  const known = await runLocally("2026-11");
  const bytes = onlyFile(known);
  assertKnownCsv(bytes);
  assert.ok(known.chunks.length > 1);
  assert.ok(known.chunks.every((chunk) => chunk.length <= 64 * 1024));

  const other = onlyFile(await runLocally("2027-02"));
  // assert.ok avoids printing a 2 MB diff on failure.
  assert.ok(other.toString() === bytes.toString().replaceAll("2026-11", "2027-02"));
});

test("input is exactly one YYYY-MM month", () => {
  assert.deepEqual(job.input.parse({ month: "2026-11" }), { month: "2026-11" });
  for (const value of [
    undefined, null, "2026-11", [], {}, { month: 202611 }, { month: "2026-1" },
    { month: "2026-00" }, { month: "2026-13" }, { month: "2026-11\n" },
    { month: "2026-11", accountId: "alice" },
  ]) {
    assert.throws(() => job.input.parse(value), /YYYY-MM/);
  }
});

test("cancellation saves no file, and a fresh run needs nothing from it", async () => {
  const reason = new Error("cancelled locally");
  const early = await runLocally("2026-11", { signal: AbortSignal.abort(reason) });
  assert.equal(early.outcome.reason, reason);
  assert.equal(early.files.length, 0);

  // Abort from an event-loop callback, as a real cancellation would arrive.
  const controller = new AbortController();
  const midway = await runLocally("2026-11", {
    signal: controller.signal,
    onChunk: (count) => count === 3 && setImmediate(() => controller.abort(reason)),
  });
  assert.equal(midway.outcome.reason, reason);
  assert.equal(midway.files.length, 0);
  assert.ok(midway.chunks.length >= 3);
  assert.ok(Buffer.concat(midway.chunks).length < BYTES);

  assertKnownCsv(onlyFile(await runLocally("2026-11")));
});
