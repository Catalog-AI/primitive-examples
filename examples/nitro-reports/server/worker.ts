import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { HTTPError } from "nitro";

const dir = join(import.meta.dirname, "../first-job");

export function worker(args: string[], input?: unknown): Promise<unknown> {
  const reading = args[0] === "status";
  const missing = () => new HTTPError({ status: 404, message: "No saved report." });
  if (reading && !existsSync(join(dir, "requests.sqlite"))) throw missing();

  return new Promise((resolve, reject) => {
    const unavailable = () => reject(new HTTPError({
      status: 503, message: "Check the original report ID before retrying.",
    }));
    // Keep the handler asynchronous. Pass the snapshot on stdin, never through a shell.
    const child = execFile(process.execPath, [join(dir, "worker.mjs"), ...args], {
      timeout: args[0] === "work-next" ? 0 : 10_000,
      maxBuffer: 512 * 1024,
      env: {},
    }, (error, stdout, stderr) => {
      if (error) {
        if (reading && stderr.trim() === "No saved request has this ID.") return reject(missing());
        return unavailable();
      }
      try {
        resolve(JSON.parse(stdout));
      } catch {
        unavailable();
      }
    });
    child.stdin?.on("error", unavailable);
    child.stdin?.end(JSON.stringify(input));
  });
}
