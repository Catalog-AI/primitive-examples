// Run the exported job with an in-memory artifact sink, without an API key.
import assert from "node:assert/strict";
import { hash } from "node:crypto";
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
const manifest = JSON.parse(await readFile(new URL("../jobs/report.json", import.meta.url)));
for (const key of ["name", "timeoutSeconds", "maxAttempts"]) assert.equal(job[key], manifest[key]);
const input = job.input.parse({ accountId: "demo", month: "2026-11" });
let content = "", percent = 0, writes = 0;
const result = await job.run(input, {
  attempt: 1,
  signal: new AbortController().signal,
  log() {},
  async progress(value) {
    assert(value > percent && value <= 100);
    percent = value;
  },
  artifacts: {
    async put(name, chunks, type) {
      assert.equal(name, "report.csv");
      assert.equal(type, "text/csv");
      for await (const chunk of chunks) content += chunk;
      writes++;
      return { id: "local_demo" };
    }
  }
});
assert.equal(result.artifactId, "local_demo");
assert.equal(writes, 1);
assert.equal(percent, 100);
const bytes = Buffer.byteLength(content);
const sha256 = hash("sha256", content);
assert.equal(bytes, 4107);
assert.equal(sha256, "a1e1d2a5788c23148cd3930e70b642c2d6afdb9bd4b43159907876879cd99ace");
console.log({ mode: "local", writes, bytes, sha256 });
