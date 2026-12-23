import { Jobs, JobsError } from "@primitivesystemsdev/sdk";
import { FatalError, getWorkflowMetadata, RetryableError, sleep } from "workflow";
import { withStore } from "./store";

export async function inventory(ticket: string) {
  "use workflow";
  const id = await send(ticket, getWorkflowMetadata().workflowRunId);
  for (let i = 0; i < 3; i++) {
    if (i) await sleep("30s");
    const result = await read(id);
    if (result) return result;
  }
  // The job can still finish. Keep the receipt for a later read.
  return { outcome: "still_pending" } as const;
}

function client() {
  const port = process.env.INVENTORY_TEST_PORT;
  if (!port || !/^\d{1,5}$/.test(port)) throw new FatalError("Missing local fixture");
  return new Jobs({
    baseUrl: `http://127.0.0.1:${port}`,
    apiKey: "synthetic-only",
    retries: 0,
    timeoutMs: 2_000,
  });
}

function classify(error: unknown): never {
  if (error instanceof JobsError && [0, 408, 502, 503, 504].includes(error.status)) {
    throw new RetryableError("Transient jobs request failure", { retryAfter: "1s" });
  }
  throw new FatalError("Inspect the saved request before taking further action");
}

async function send(ticket: string, workflow: string) {
  "use step";
  const row = withStore(db => db.prepare(
    `UPDATE requests SET workflow = ? WHERE ticket = ? AND (workflow IS NULL OR workflow = ?)
     RETURNING stock, created, receipt`
  ).get(workflow, ticket, workflow));
  if (!row) throw new FatalError("No matching request");
  if (typeof row.receipt === "string") return row.receipt;
  if (Date.now() - Number(row.created) > 60_000) throw new FatalError("Too late to submit");
  const receipt = await client().runs.create("inventory", {
    input: { seed: 41, stock: row.stock, trials: 100_000 },
    idempotencyKey: ticket,
  }).catch(classify);
  if (receipt.job !== "inventory" || typeof receipt.id !== "string" || !receipt.id) {
    throw new FatalError("Invalid receipt");
  }
  withStore(db => db.prepare("UPDATE requests SET receipt = ? WHERE ticket = ?")
    .run(receipt.id, ticket));
  return receipt.id;
}
send.maxRetries = 1;

async function read(id: string) {
  "use step";
  const run = await client().runs.get(id).catch(classify);
  if (run.id !== id || run.job !== "inventory") throw new FatalError("Mismatched run");
  switch (run.status) {
    case "queued": case "starting": case "running": case "retry_wait": case "cancel_requested":
      return null;
    case "cancelled": case "failed": case "timed_out":
      return { outcome: run.status };
    case "succeeded": {
      const data = run.output as { trials?: unknown; stockouts?: unknown } | null;
      const count = data?.stockouts;
      if (data?.trials !== 100_000 || typeof count !== "number" ||
          !Number.isInteger(count) || count < 0 || count > data.trials) {
        return { outcome: "result_unavailable" };
      }
      return { outcome: "report", stockouts: count, trials: data.trials };
    }
    default: throw new FatalError("Unknown run status");
  }
}
read.maxRetries = 1;
