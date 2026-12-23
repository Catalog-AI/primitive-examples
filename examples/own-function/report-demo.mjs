// Try the installed worker with sample.json. Run request, then work, then download.
import { Buffer } from "node:buffer";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const reportId = "example-report";
const userId = "example-user"; // In your app, this comes from server-side auth.
const expected = Buffer.from('{"region":"São Paulo","requests":20,"p95Ms":260,"overBudget":2}');

const runFile = promisify(execFile);
const worker = fileURLToPath(new URL("./first-job/worker.mjs", import.meta.url));

// This calls the handler in process. The host is a placeholder and nothing listens.
async function send(path, init) {
  const { handleReportRequest } = await import("./requests.mts");
  return handleReportRequest(new Request(`http://localhost/reports/${reportId}${path}`, init), userId);
}

async function readStatus(response) {
  const { status } = await response.json();
  if (response.status === 202 && status === "pending") return status;
  if (response.status === 200 && status === "succeeded") return status;
  throw new Error("Unexpected status response");
}

const commands = {
  async request() {
    // Send the file's original bytes so that a retry can match the saved request.
    const body = await readFile(new URL("./sample.json", import.meta.url));
    const headers = { "content-type": "application/json" };
    const status = await readStatus(await send("", { method: "POST", headers, body }));
    console.log(status === "pending" ? "Request saved. Run work next." : "Report already finished. Run download next.");
  },

  async work() {
    // Match the job ID in requests.mts so that no other pending request can run.
    const jobId = createHash("sha256").update(JSON.stringify([userId, reportId])).digest("hex");
    await runFile(process.execPath, [worker, "work-next", "--id", jobId], {
      cwd: import.meta.dirname,
      env: {},
      killSignal: "SIGKILL",
      timeout: 30_000,
      windowsHide: true,
    });
    // A clean exit is not enough. Check the saved status too.
    if (await readStatus(await send("")) !== "succeeded") throw new Error("Report still pending");
    console.log("Report finished. Run download next.");
  },

  async download() {
    const response = await send("/result");
    const bytes = Buffer.from(await response.arrayBuffer());
    if (response.status !== 200 || !bytes.equals(expected)) throw new Error("Unexpected result");
    // Only the report goes to stdout, so it can be redirected to a file.
    process.stdout.write(bytes);
    console.error(`\nChecked ${bytes.length} bytes.`);
  },
};

const failures = {
  request: "The save was not confirmed. Check that first-job exists, then repeat request with sample.json unchanged.",
  work: "The report was not confirmed as finished. Check that request succeeded, then run work again.",
  download: "The expected report is not available. Check that work succeeded and that the sample and function are unchanged.",
};

const [command, ...extra] = process.argv.slice(2);
if (extra.length || !Object.hasOwn(commands, command ?? "")) {
  console.error("Usage is report-demo.mjs followed by request, work or download.");
  process.exitCode = 2;
} else {
  try {
    await commands[command]();
  } catch {
    // Exceptions can hold paths or input values, so print only a fixed message.
    console.error(failures[command]);
    process.exitCode = 1;
  }
}
