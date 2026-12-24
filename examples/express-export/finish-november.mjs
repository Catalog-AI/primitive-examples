// Manual operator action for the synthetic account and key used in server.mjs.
// Run from the example root. Never infer the owner from an HTTP request body.
import { execFileSync } from "node:child_process";
import { hash } from "node:crypto";

const id = hash("sha256", JSON.stringify(["demo", "november"]));
function worker(...args) {
  const value = execFileSync(process.execPath, ["worker.mjs", ...args], {
    cwd: "first-export", env: {}, timeout: 30_000, stdio: ["ignore", "pipe", "ignore"],
  });
  return JSON.parse(value);
}

try {
  if (process.argv.length !== 2) throw Error();
  // Reject a partially saved row before picking up anything.
  worker("summary");
  const saved = worker("status", id);
  if (saved.id !== id || saved.month !== "2026-11") throw Error();
  const result = saved.status === "pending" ? worker("work", id) : saved;
  if (result.id !== id || result.month !== "2026-11" || result.status !== "succeeded") throw Error();
  console.log(JSON.stringify(result));
} catch {
  console.error("November is unconfirmed. Check the original account, key, month and queue before retrying.");
  process.exitCode = 1;
}
