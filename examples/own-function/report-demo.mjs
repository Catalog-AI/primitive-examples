// Try the installed worker with sample.json. Run request, then work, then download.
// If you lose the reply to request, run confirm. It never saves a request.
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

// Send the file's original bytes so that they can match the saved request.
async function postSample(path) {
  const body = await readFile(new URL("./sample.json", import.meta.url));
  return send(path, { method: "POST", headers: { "content-type": "application/json" }, body });
}

// Require the original saved request. The handler never saves on this path.
async function confirmSaved() {
  failure = "confirm";
  const response = await postSample("/confirm");
  const { status } = await response.json();
  if (response.status !== 200 || response.headers.get("location") !== `/reports/${reportId}` ||
      !["pending", "succeeded"].includes(status)) {
    throw new Error("Request not confirmed");
  }
  failure = command;
  return status;
}

const commands = {
  async request() {
    const status = await readStatus(await postSample(""));
    console.log(status === "pending" ? "Request saved. Run work next." : "Report already finished. Run download next.");
  },

  async confirm() {
    const status = await confirmSaved();
    console.log(status === "pending"
      ? "Request confirmed, still pending. Run work next."
      : "Request confirmed, report finished. Run download next.");
  },

  async work() {
    if (await confirmSaved() === "succeeded") {
      console.log("Report finished. Run download next.");
      return;
    }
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
    if (await confirmSaved() !== "succeeded") throw new Error("Report still pending");
    console.log("Report finished. Run download next.");
  },

  async download() {
    await confirmSaved();
    const response = await send("/result");
    const bytes = Buffer.from(await response.arrayBuffer());
    if (response.status !== 200 || !bytes.equals(expected)) throw new Error("Unexpected result");
    // Only the report goes to stdout, so it can be redirected to a file.
    process.stdout.write(bytes);
    console.error(`\nChecked ${bytes.length} bytes.`);
  },
};

const failures = {
  request: "The save was not confirmed. Do not repeat request. Run confirm to check the original queue.",
  confirm: "The original request was not confirmed. Stop and do not repeat request. Check that this is the original app, " +
    "that report-worker/first-job and its requests.sqlite were not moved or replaced, and that sample.json is unchanged. " +
    "Then run confirm again.",
  work: "The request is saved, but the report was not confirmed as finished. Inspect the function and input before running work again.",
  download: "The expected report is not available. Check that work succeeded and that the sample and function are unchanged.",
};

const [command, ...extra] = process.argv.slice(2);
let failure = command; // Which message to print if the current step fails.
if (extra.length || !Object.hasOwn(commands, command ?? "")) {
  console.error("Usage is report-demo.mjs followed by request, confirm, work or download.");
  process.exitCode = 2;
} else {
  try {
    await commands[command]();
  } catch {
    // Exceptions can hold paths or input values, so print only a fixed message.
    console.error(failures[failure]);
    process.exitCode = 1;
  }
}
