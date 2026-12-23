import { createRequire } from "node:module";
import { resolve } from "node:path";

// Load the generated client in Node so the file paths stay relative to the worker.
const fromApp = createRequire(resolve("package.json"));
const id = "svelte-demo-1";
const cents = new TextEncoder().encode("[50, 75, 125]\n");

export async function invoice(save = false) {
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
