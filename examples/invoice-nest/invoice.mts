import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readJobResult, readJobStatusChecked } from "./invoice-worker/first-job/client.mjs";

const execute = promisify(execFile);
const queue = new URL("./invoice-worker/first-job/", import.meta.url);

export class InvoiceError extends Error {}

// A Nest provider with no dependencies. It can finish a saved job, never submit one.
export class InvoiceWorker {
  async finish(id: string, approved: Uint8Array) {
    const input = Buffer.from(approved);
    const check = async () => {
      const reply = await readJobStatusChecked(id, input);
      if (!reply.ok) throw new InvoiceError(`Cannot confirm invoice: ${reply.outcome}. Stop and check the original queue and input.`);
      return reply.receipt;
    };

    let receipt = await check();
    if (receipt.status === "pending") {
      try {
        await execute(process.execPath, ["worker.mjs", "work-next", "--id", id], {
          cwd: queue, env: {}, timeout: 30_000, killSignal: "SIGKILL", maxBuffer: 16_384,
        });
      } catch {
        throw new InvoiceError("Pickup failed or timed out. Check the saved request before another attempt.");
      }
      receipt = await check();
    }

    if (receipt.status !== "succeeded") throw new InvoiceError("Invoice still pending.");
    const result = await readJobResult(receipt);
    const value = result.ok && result.value;
    if (!value || typeof value !== "object" || !("count" in value) || !("total" in value) ||
        !Number.isSafeInteger(value.count) || !Number.isSafeInteger(value.total)) {
      throw new InvoiceError("Could not verify the saved invoice.");
    }
    return { id, count: value.count, total: value.total };
  }
}
