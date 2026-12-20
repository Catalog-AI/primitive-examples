// Run the exported job with an in-memory artifact sink, without an API key.
import assert from "node:assert/strict";
import { once } from "node:events";
import { Worker } from "node:worker_threads";
import { readFile } from "node:fs/promises";
import job from "../jobs/report.ts";
// Create Next App downloads only nextjs/. Its worker and manifest must stay
// identical to the standalone source used in other examples.
for (const name of ["report.ts", "report.json"]) {
  assert.deepEqual(
    await readFile(new URL("../nextjs/jobs/" + name, import.meta.url)),
    await readFile(new URL("../jobs/" + name, import.meta.url)),
    "Update both copies of " + name,
  );
}
const manifest = JSON.parse(
  await readFile(new URL("../jobs/report.json", import.meta.url)),
);
for (const key of ["name", "timeoutSeconds", "maxAttempts"])
  assert.equal(job[key], manifest[key]);

// Check every attempt against the same known-good CSV.
const expected = {
  name: "report.csv",
  type: "text/csv",
  bytes: 4107,
  sha256: "a1e1d2a5788c23148cd3930e70b642c2d6afdb9bd4b43159907876879cd99ace",
};
const receiptId = "exp_" + "e".repeat(32);
let committed;
let writes = 0;
async function check(attempt, retryAfterWrite, expectedExit) {
  const fileId = "art_" + (retryAfterWrite ? attempt : 0).toString().repeat(32);
  const worker = new Worker(new URL("./report-attempt.mjs", import.meta.url), {
    workerData: { attempt, retryAfterWrite, fileId },
    env: {},
    execArgv: [],
  });
  const events = [];
  worker.on("message", (event) => {
    events.push(event);
    if (event.commit) {
      const fresh = !committed;
      assert.equal(event.commit, fileId);
      if (fresh) {
        committed = events[0].file;
        writes++;
      } else
        assert.deepEqual(
          events[0].file,
          committed,
          "The retry changed the committed report",
        );
      worker.postMessage({ id: receiptId, committed: fresh });
    }
  });
  const timeout = setTimeout(() => worker.terminate(), 10_000);
  try {
    const [exit] = await once(worker, "exit");
    assert.equal(exit, expectedExit, "Unexpected exit on attempt " + attempt);
  } finally {
    clearTimeout(timeout);
  }
  assert.deepEqual(events[0]?.file, expected);
  if (retryAfterWrite) assert.equal(events[1]?.commit, fileId);
  if (expectedExit === 42) {
    assert.equal(
      events.length,
      2,
      "The interrupted attempt must not return success",
    );
    return;
  }
  assert.equal(events.length, retryAfterWrite ? 3 : 2);
  const result = events.at(-1).output;
  assert.equal(
    result?.artifactId,
    fileId,
    "Return this attempt's file.id as artifactId. Keep the commit receipt separate.",
  );
  if (retryAfterWrite)
    assert.equal(result.receipt, receiptId, "Return receipt.id as receipt");
}

await check(1, false, 0);
await check(1, true, 42);
await check(2, true, 0);
assert.equal(writes, 1);
console.log({
  mode: "local",
  writes,
  bytes: expected.bytes,
  sha256: expected.sha256,
  retry: "one receipt, second attempt's file",
});
