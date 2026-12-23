// Keep this file beside worker.mjs in the generated first-job directory.
// Authorize the caller first. Supply the original JSON bytes and a stable ID.
// Only a separate work-next process imports or calls the calculation.
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

const worker = fileURLToPath(new URL("./worker.mjs", import.meta.url));
const maxBytes = 262144;
const safeId = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const failed = (outcome) => ({ ok: false, outcome });

// Save one request. Only replay with the same ID and identical bytes.
// A status lookup alone cannot tell you which bytes were saved for an ID.
export async function requestJob(id, input, options) {
  if (!(input instanceof Uint8Array) || !input.length || input.length > maxBytes) {
    return failed("not_started");
  }
  // Copy now so later changes to the caller's buffer can't alter the request.
  return runWorker("request", id, Buffer.from(input), options);
}

export async function readJobStatus(id, options) {
  return runWorker("status", id, undefined, options);
}

function runWorker(action, id, input, options) {
  const timeoutMs = options?.timeoutMs ?? 10_000;
  if (typeof id !== "string" || !safeId.test(id) ||
      !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000) {
    return failed("not_started");
  }
  return new Promise((resolve) => {
    try {
      const child = execFile(process.execPath, [worker, action, id], {
        cwd: import.meta.dirname,
        env: {},
        maxBuffer: 16_384,
        timeout: timeoutMs,
        killSignal: "SIGKILL",
        windowsHide: true,
      }, (error, stdout) => resolve(error ? failed("unknown") : readReceipt(stdout, id)));
      // A worker can reject the request before reading stdin. Trust only a successful receipt.
      child.stdin?.on("error", () => resolve(failed("unknown")));
      child.stdin?.end(input);
    } catch {
      resolve(failed("unknown"));
    }
  });
}

// Copy only known receipt fields so unexpected output never reaches the caller.
function readReceipt(stdout, id) {
  let value;
  try {
    value = JSON.parse(stdout);
  } catch {
    return failed("unknown");
  }
  if (value?.id !== id) return failed("unknown");
  const { status, bytes, sha256 } = value;
  if (status === "pending") return { ok: true, receipt: { id, status } };
  if (status === "succeeded" && Number.isInteger(bytes) && bytes > 0 && bytes <= maxBytes &&
      typeof sha256 === "string" && /^[0-9a-f]{64}$/.test(sha256)) {
    return { ok: true, receipt: { id, status, bytes, sha256 } };
  }
  return failed("unknown");
}
