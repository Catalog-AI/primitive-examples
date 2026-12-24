// Keep this file beside worker.mjs in the generated first-job directory.
// Authorize the caller first. Supply the original JSON bytes and a stable ID.
// This client never imports or calls the calculation. Run work-next separately.
import { execFile } from "node:child_process";
import { hash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { workerRuntimeError } from "./check-job-input.mjs";

// Stop before the app accepts requests, even when npm only warned about engines.
const runtimeError = workerRuntimeError();
if (runtimeError) throw new Error(runtimeError);

const worker = fileURLToPath(new URL("./worker.mjs", import.meta.url));
const maxBytes = 262144;
const safeId = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const failed = (outcome) => ({ ok: false, outcome });

// Save one request. Only replay with the same ID and identical bytes.
// A status lookup alone cannot tell you which bytes were saved for an ID.
export async function requestJob(id, input, options) {
  return withInput("request", id, input, options);
}

// Like requestJob, but returns the outcome "conflict" when the worker confirms that this
// ID was saved with different bytes or a different job definition. Any doubt stays "unknown".
export async function requestJobChecked(id, input, options) {
  return withInput("request-checked", id, input, options);
}

// After a lost reply, confirm that an ID was saved with these exact bytes and this job
// definition before reading its result. This never saves or replays a request.
// "conflict" is a confirmed mismatch. A missing ID or unreadable queue is "unknown".
export async function readJobStatusChecked(id, input, options) {
  return withInput("confirm", id, input, options);
}

function withInput(action, id, input, options) {
  if (!(input instanceof Uint8Array) || !input.length || input.length > maxBytes) {
    return failed("not_started");
  }
  // Copy now so later changes to the caller's buffer can't alter the request.
  return runWorker(action, id, Buffer.from(input), options);
}

export async function readJobStatus(id, options) {
  return runWorker("status", id, undefined, options);
}

// Read the saved value for a succeeded receipt. This never runs the calculation.
// Authorize the caller and choose the correct queue before passing its receipt.
export async function readJobResult(receipt, options) {
  let saved;
  try {
    // Keep the original fields even if the caller changes the receipt while waiting.
    saved = copyReceipt(receipt);
  } catch {
    return failed("not_started");
  }
  if (saved?.status !== "succeeded") return failed("not_started");
  return runWorker("result", saved.id, undefined, options, saved);
}

function runWorker(action, id, input, options, saved) {
  let timeoutMs;
  try {
    timeoutMs = options?.timeoutMs ?? 10_000;
  } catch {
    return failed("not_started");
  }
  if (typeof id !== "string" || !safeId.test(id) ||
      !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000) {
    return failed("not_started");
  }
  return new Promise((resolve) => {
    try {
      const child = execFile(process.execPath, [worker, action, id], {
        cwd: import.meta.dirname,
        env: {},
        encoding: "buffer",
        // execFile limits each stream. Allow the JSON plus one newline and room for stderr.
        maxBuffer: saved ? Math.max(16_384, saved.bytes + 1) : 16_384,
        timeout: timeoutMs,
        killSignal: "SIGKILL",
        windowsHide: true,
      }, (error, stdout) => {
        if (error) return resolve(failed("unknown"));
        if ((action === "request-checked" || action === "confirm") && isConflict(stdout, id)) {
          return resolve(failed("conflict"));
        }
        resolve(saved ? readValue(stdout, saved) : readReceipt(stdout, id));
      });
      // A worker can reject the request before reading stdin. Trust only a successful reply.
      child.stdin?.on("error", () => resolve(failed("unknown")));
      child.stdin?.end(input);
    } catch {
      resolve(failed("unknown"));
    }
  });
}

// Accept only the worker's exact JSON line for this ID. Anything else is not a conflict.
function isConflict(stdout, id) {
  return stdout.equals(Buffer.from(`${JSON.stringify({ id, status: "conflict" })}\n`));
}

function readReceipt(stdout, id) {
  try {
    const receipt = copyReceipt(JSON.parse(stdout.toString()));
    if (receipt?.id === id) return { ok: true, receipt };
  } catch {
    // Report malformed output as unknown without exposing it.
  }
  return failed("unknown");
}

// Copy only known receipt fields so unexpected output never reaches the caller.
// Return undefined for an invalid receipt. Reading a missing value or a getter can throw.
function copyReceipt(value) {
  const { id, status, bytes, sha256 } = value;
  if (typeof id !== "string" || !safeId.test(id)) return;
  if (status === "pending") return { id, status };
  if (status === "succeeded" && Number.isInteger(bytes) && bytes > 0 && bytes <= maxBytes &&
      typeof sha256 === "string" && /^[0-9a-f]{64}$/.test(sha256)) {
    return { id, status, bytes, sha256 };
  }
}

// The worker prints compact JSON and one newline. The receipt covers only the JSON.
function readValue(stdout, { bytes, sha256 }) {
  try {
    const json = stdout.subarray(0, bytes);
    if (stdout.length === bytes + 1 && stdout[bytes] === 0x0a && hash("sha256", json) === sha256) {
      const value = JSON.parse(json.toString());
      // Invalid UTF-8 or extra whitespace can't survive this round trip.
      if (Buffer.from(JSON.stringify(value)).equals(json)) return { ok: true, value };
    }
  } catch {
    // Report malformed output as unknown without exposing it.
  }
  return failed("unknown");
}
