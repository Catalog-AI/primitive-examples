import { requestJob } from "./first-job/client.mjs";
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

// Pass X-GitHub-Delivery and X-GitHub-Event as id and name after authorizing the repository.
export async function receive({ id, name, payload }: Delivery) {
  if (name !== "workflow_job" || payload?.action !== "completed") {
    return new Response(null, { status: 204 });
  }

  const repositoryId = payload.repository?.id;
  const job = payload.workflow_job;
  if (typeof id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ||
      !positiveId(repositoryId) || !job || !positiveId(job.id) ||
      job.status !== "completed" || !Array.isArray(job.steps)) {
    return new Response(null, { status: 400 });
  }

  // Stable field order gives identical bytes on redelivery. Omit names and URLs.
  const input: JobTimings = { repositoryId, jobId: job.id, steps: job.steps.map(timing) };
  const bytes = Buffer.from(JSON.stringify(input));
  if (bytes.length > 256 * 1024) return new Response(null, { status: 413 });

  const saved = await requestJob(id.toLowerCase(), bytes, { timeoutMs: 3000 });
  if (!saved.ok) return new Response(null, { status: 503 });
  return Response.json(saved.receipt, {
    status: saved.receipt.status === "pending" ? 202 : 200,
  });
}

// A short-lived local caller. No HTTP listener or GitHub connection.
if (import.meta.main) {
  const { default: delivery } = await import("./delivery.json", { with: { type: "json" } });
  const response = await receive(delivery);
  const receipt = response.ok && response.status !== 204 ? await response.json() : null;
  console.log(JSON.stringify({ httpStatus: response.status, receipt }));
  if (!response.ok) process.exitCode = 1;
}
