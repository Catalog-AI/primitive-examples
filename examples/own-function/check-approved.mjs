// Check report-route.mjs in a private temporary copy of the installed worker.
// It needs the installed layout and never opens the app or its queues.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

// Copy by name only, so saved SQLite files stay where they are.
const files = [
  "report-route.mjs",
  "report.mts",
  "sample.json",
  "first-job/client.mjs",
  "first-job/worker.mjs",
  "first-job/_serve.mjs",
  "first-job/check-job-input.mjs",
  "first-job/job.json",
];
const expected = '{"region":"São Paulo","requests":20,"p95Ms":260,"overBudget":2}';
const pending = [202, '{"status":"pending"}'];
const refused = [404, '{"status":"not_found"}'];

const dir = await mkdtemp(join(tmpdir(), "approved-report-"));
try {
  await mkdir(join(dir, "first-job"));
  for (const file of files) await copyFile(new URL(file, import.meta.url), join(dir, file));
  const input = await readFile(join(dir, "sample.json"));
  // The copied handler imports the copied client, which uses the copied queue directory.
  const { createReportHandler } = await import(pathToFileURL(join(dir, "report-route.mjs")).href);

  // Stand in for the app's lookup. Access is revoked after the given number of approvals.
  async function send(method, key, approvals = Infinity) {
    const handle = createReportHandler(async () => approvals-- > 0 ? { key, input } : null);
    const response = await handle(new Request("http://localhost/approved-report", { method }));
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    return [response.status, await response.text()];
  }

  await send("POST", "older-report"); // Oldest first would run this one by mistake.
  await send("POST", "approved-report"); // Forget this reply, then confirm with a read.
  assert.deepEqual(await send("GET", "approved-report"), pending);

  await promisify(execFile)(process.execPath, ["first-job/worker.mjs", "work-next", "--id", "approved-report"], {
    cwd: dir,
    env: { TEMP: dir, TMPDIR: dir },
    killSignal: "SIGKILL",
    timeout: 30_000,
    windowsHide: true,
  });

  // Revoke access before the first check, then between the two checks.
  for (const approvals of [0, 1]) {
    assert.deepEqual(await send("GET", "approved-report", approvals), refused);
  }
  assert.deepEqual(await send("GET", "approved-report"), [200, `{"status":"succeeded","result":${expected}}`]);
  assert.deepEqual(await send("GET", "older-report"), pending, "only the chosen job may run");
} finally {
  await rm(dir, { recursive: true, force: true });
}

// Only the report goes to stdout.
console.log(expected);
console.error("Approved-report check passed.");
