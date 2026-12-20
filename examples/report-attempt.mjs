// The generated report exits after its first commit. Keep the test's receipt
// in the parent so process.exit(42) can really stop this attempt.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { parentPort, workerData } from "node:worker_threads";
import job from "../jobs/report.ts";

const { attempt, retryAfterWrite, fileId } = workerData;
const input = job.input.parse({
  accountId: "demo",
  month: "2026-11",
  retryAfterWrite,
});
let percent = 0,
  staged = false,
  sent = false;
const output = await job.run(input, {
  runId: retryAfterWrite ? "run_retry" : "run_normal",
  attemptId: "attempt_" + attempt,
  attempt,
  signal: new AbortController().signal,
  log() {},
  async progress(value) {
    assert(value > percent && value <= 100);
    percent = value;
  },
  artifacts: {
    async put(name, chunks, type) {
      assert(!staged, "Expected one report file per attempt");
      const digest = createHash("sha256");
      let bytes = 0;
      const parts =
        typeof chunks === "string" || chunks instanceof Uint8Array
          ? [chunks]
          : chunks;
      for await (const chunk of parts) {
        bytes += Buffer.byteLength(chunk);
        digest.update(chunk);
      }
      staged = true;
      parentPort.postMessage({
        file: { name, type, bytes, sha256: digest.digest("hex") },
      });
      return { id: fileId };
    },
    async commit(id) {
      assert(
        staged && !sent && id === fileId,
        "Commit this attempt's file.id once",
      );
      sent = true;
      parentPort.postMessage({ commit: id });
      const [receipt] = await once(parentPort, "message");
      return receipt;
    },
  },
});
assert.equal(percent, 100);
parentPort.postMessage({ output });
