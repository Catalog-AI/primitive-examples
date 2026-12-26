// One local demo queue. Keep it in place between the check and pickup.
import { execFileSync } from "node:child_process";

function worker(...args) {
  const output = execFileSync(process.execPath, ["worker.mjs", ...args], {
    cwd: new URL("./first-export/", import.meta.url),
    env: {}, timeout: 10_000, maxBuffer: 8192, stdio: ["ignore", "pipe", "ignore"],
  });
  return JSON.parse(output);
}

try {
  if (process.argv.length !== 2) throw Error();
  worker("summary"); // Reject partially saved rows.
  const saved = worker("status", "november");
  if (saved.id !== "november" || saved.month !== "2026-11") throw Error();

  const result = saved.status === "pending" ? worker("work", saved.id) : saved;
  if (result.id !== saved.id || result.month !== saved.month ||
      result.status !== "succeeded" || result.rows !== 100_000 ||
      result.bytes !== 2_377_880 ||
      result.sha256 !== "0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e") {
    throw Error();
  }
  console.log(JSON.stringify(result));
} catch {
  console.error("November 2026 is unconfirmed. Keep the original project and check the saved request.");
  process.exitCode = 1;
}
