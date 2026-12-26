import { lstatSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const id = "svelte-demo-1";
const cents = new TextEncoder().encode("[50, 75, 125]\n");

// A new scaffold can exist before its worker. Never initialize or import it on GET.
export function workerState(cwd = process.cwd()) {
  const root = resolve(cwd, "../invoice-worker");
  const job = resolve(root, "first-job");
  /** @param {string} path */
  const stat = path => lstatSync(path, { throwIfNoEntry: false });
  try {
    const folder = stat(root);
    if (!folder) return "missing";
    if (folder.isDirectory() && stat(job)?.isDirectory() && stat(resolve(root, "report.mts"))?.isFile() &&
        ["worker.mjs", "client.mjs", "job.json"].every(file => stat(resolve(job, file))?.isFile())) {
      const config = JSON.parse(readFileSync(resolve(job, "job.json"), "utf8"));
      if (config.spec === "./report.mts#buildReport" && !config.state) return "ready";
    }
  } catch {
    // Leave partial or unreadable setups alone.
  }
  return "incompatible";
}

export async function invoice(save = false) {
  if (workerState() !== "ready") return { ok: false, message: "Check the original invoice worker before continuing." };
  // Resolve from the app so the generated client stays outside Vite.
  const fromApp = createRequire(resolve("package.json"));
  const client = fromApp("../invoice-worker/first-job/client.mjs");
  const reply = save ? await client.requestJob(id, cents) : await client.readJobStatus(id);
  if (!reply.ok) {
    return { ok: false, message: save
      ? "Save unconfirmed. Repeat Save with the same input."
      : "No status available. Check the queue or save the sample first." };
  }
  if (reply.receipt.status === "pending") return { ok: true, message: "Saved. Waiting for the worker." };

  const report = await client.readJobResult(reply.receipt);
  if (!report.ok || report.value?.count !== 3 || report.value?.total !== 250) {
    return { ok: false, message: "Could not verify the sample result." };
  }
  const { count, total } = report.value;
  return { ok: true, message: `${count} invoices total ${total} cents.` };
}
