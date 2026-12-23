// Use a succeeded receipt from the authorized status check in requests.mts.
import { execFile } from "node:child_process";
import { hash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

export type SucceededReceipt = { id: string; status: "succeeded"; bytes: number; sha256: string };
export type Result = { ok: true; bytes: Uint8Array<ArrayBuffer> } | { ok: false };

const runFile = promisify(execFile);
const worker = fileURLToPath(new URL("./first-job/worker.mjs", import.meta.url));
const maxBytes = 262_144;

export async function readResult(
  receipt: SucceededReceipt,
  options?: { timeoutMs?: number },
): Promise<Result> {
  try {
    const { id, status, bytes, sha256 } = receipt;
    const timeoutMs = options?.timeoutMs ?? 10_000;
    if (status !== "succeeded" ||
        typeof id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id) ||
        !Number.isInteger(bytes) || bytes < 1 || bytes > maxBytes ||
        typeof sha256 !== "string" || !/^[0-9a-f]{64}$/.test(sha256) ||
        !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000) {
      return { ok: false };
    }
    const { stdout } = await runFile(process.execPath, [worker, "result", id], {
      cwd: import.meta.dirname,
      encoding: "buffer",
      env: Object.create(null), // Pass no app settings to the reader.
      killSignal: "SIGKILL",
      maxBuffer: maxBytes + 1,
      timeout: timeoutMs,
      windowsHide: true,
    });
    if (stdout.length !== bytes + 1 || stdout[bytes] !== 0x0a) return { ok: false };
    const json = new Uint8Array(stdout.subarray(0, bytes));
    if (hash("sha256", json) !== sha256) return { ok: false };
    JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(json));
    return { ok: true, bytes: json };
  } catch {
    return { ok: false };
  }
}
