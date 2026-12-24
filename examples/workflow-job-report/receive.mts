import * as client from "./first-job/client.mjs";
import type { JobTimings } from "./timings.mts";

// Just the fields this handler reads from an already verified delivery.
type Step = {
  number: number;
  status: string;
  conclusion: string | null;
  started_at: string | null;
  completed_at: string | null;
};

type Delivery = {
  id: string;
  name: string;
  payload: {
    action?: string;
    repository?: { id: number };
    workflow_job?: { id: number; status: string; steps: Step[] };
  };
};

function positiveId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function timing(step: Step) {
  if (step?.status !== "completed" || step.conclusion === "skipped" ||
      !Number.isSafeInteger(step.number) || typeof step.started_at !== "string" ||
      typeof step.completed_at !== "string") return null;
  const start = Date.parse(step.started_at);
  const end = Date.parse(step.completed_at);
  return end >= start ? { number: step.number, start, end } : null;
}

async function receiptFor({ id, name, payload }: Delivery, lookup: typeof client.requestJobChecked) {
  if (name !== "workflow_job" || payload?.action !== "completed") {
    return 204;
  }

  const repositoryId = payload.repository?.id;
  const job = payload.workflow_job;
  if (typeof id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ||
      !positiveId(repositoryId) || !job || !positiveId(job.id) ||
      job.status !== "completed" || !Array.isArray(job.steps)) {
    return 400;
  }

  // Stable field order gives identical bytes on redelivery. Omit names and URLs.
  const input: JobTimings = { repositoryId, jobId: job.id, steps: job.steps.map(timing) };
  const bytes = Buffer.from(JSON.stringify(input));
  if (bytes.length > 256 * 1024) return 413;

  const saved = await lookup(id.toLowerCase(), bytes, { timeoutMs: 3000 });
  if (!saved.ok) return saved.outcome === "conflict" ? 409 : 503;
  return saved.receipt;
}

// Pass X-GitHub-Delivery and X-GitHub-Event as id and name after authorizing the repository.
export async function receive(delivery: Delivery) {
  // Keep redelivery working for older clients. Only use a write on the webhook path.
  const receipt = await receiptFor(delivery, client.requestJobChecked ?? client.requestJob);
  if (typeof receipt === "number") return new Response(null, { status: receipt });
  return Response.json(receipt, { status: receipt.status === "pending" ? 202 : 200 });
}

// A short-lived local caller. No HTTP listener or GitHub connection.
if (import.meta.main) {
  const { default: delivery } = await import("./delivery.json", { with: { type: "json" } });
  const [command, extra] = process.argv.slice(2);
  if (command === undefined) {
    const response = await receive(delivery);
    const receipt = response.ok && response.status !== 204 ? await response.json() : null;
    console.log(JSON.stringify({ httpStatus: response.status, receipt }));
    if (!response.ok) process.exitCode = 1;
  } else if (extra !== undefined || (command !== "confirm" && command !== "report")) {
    fail("Use node receive.mts [confirm | report].");
  } else if (!client.readJobStatusChecked) {
    fail("This worker lacks read-only confirmation. Keep its original files and queue.");
  } else {
    const receipt = await receiptFor(delivery, client.readJobStatusChecked);
    if (typeof receipt === "number") {
      fail(receipt === 409 ? "Delivery conflicts with the saved request." : "Could not confirm this delivery.");
    } else if (command === "confirm") {
      console.log(receipt.id);
    } else if (receipt.status === "pending") {
      fail("This report is still pending.");
    } else {
      const result = await client.readJobResult(receipt);
      if (result.ok) console.log(JSON.stringify(result.value));
      else fail("Could not read the confirmed report.");
    }
  }
}

function fail(message: string) {
  console.error(message);
  process.exitCode = 1;
}
