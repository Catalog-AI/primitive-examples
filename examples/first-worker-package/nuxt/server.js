import { execFile } from "node:child_process";
import { lstat } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

// The app authorizes a stable request ID and month. No CSV data crosses this boundary.
export function requestFirstExport(id, month) {
  return receipt("request", id, month);
}

export function readFirstExport(id, month) {
  return receipt("status", id, month);
}

async function receipt(action, id, month) {
  if (typeof id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id) ||
      typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return { status: "invalid" };
  }
  try {
    // Resolve the installed package from the app root, even in a bundled Nitro server.
    const app = createRequire(resolve("package.json"));
    const worker = app.resolve("@primitivesystemsdev/first-worker/examples/first-export/worker.mjs");
    const cwd = resolve("first-export");
    if (!(await lstat(cwd)).isDirectory()) return { status: "unknown" };
    const db = await lstat(resolve(cwd, "first-export.sqlite")).catch(error => {
      if (error.code !== "ENOENT") throw error;
    });
    if (db && !db.isFile()) return { status: "unknown" };
    const args = action === "request" ? ["request", id, month] : ["status", id];
    const { stdout } = await run(process.execPath, [worker, ...args], {
      cwd, timeout: 10_000, maxBuffer: 8_192, env: {},
    });
    const reply = JSON.parse(stdout);
    if (reply.id === id && reply.month === month) {
      if (reply.status === "pending") return { status: "pending" };
      if (reply.status === "succeeded" && Number.isSafeInteger(reply.rows) && reply.rows >= 0) {
        return { status: "succeeded", rows: reply.rows };
      }
    }
  } catch {
    // A timeout can arrive after a commit. Do not retry here or expose error details.
  }
  return { status: "unknown" };
}
