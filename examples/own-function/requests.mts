// POST /reports/:id saves a job and returns 202. GET the same path for its status.
// POST /reports/:id/confirm checks the original bytes without saving or running work.
// GET /reports/:id/result returns the owner's verified JSON once the worker finishes.
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import * as sampleClient from "./first-job/client.mjs";

// A queue created by an older generator may have only the two original calls.
type Checked = (id: string, input: Uint8Array) => Promise<
  Awaited<ReturnType<typeof sampleClient.requestJob>> | { ok: false; outcome: "conflict" }
>;
type Client = Pick<typeof sampleClient, "requestJob" | "readJobStatus"> & {
  requestJobChecked?: Checked;
  readJobStatusChecked?: Checked;
};

const maxBytes = 262_144;
const defaultPath = "/reports";

function reply(status: number, body: Record<string, string>, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { ...headers, "cache-control": "no-store" } });
}

// Never return the receipt itself. It holds the internal ID and result digest.
function progress(status: "pending" | "succeeded", headers?: Record<string, string>) {
  return reply(status === "succeeded" ? 200 : 202, { status }, headers);
}

// Match buildReport's input rules without running the slow function here.
function isReportInput(value: unknown): boolean {
  const validMs = (ms: unknown) => typeof ms === "number" && Number.isFinite(ms) && ms >= 0;
  return typeof value === "object" && value !== null &&
    "region" in value && typeof value.region === "string" && value.region.trim() !== "" &&
    "budgetMs" in value && validMs(value.budgetMs) &&
    "durationsMs" in value && Array.isArray(value.durationsMs) &&
    value.durationsMs.length > 0 && value.durationsMs.every(validMs);
}

/** Returns undefined once the body exceeds maxBytes. */
async function readBody(request: Request): Promise<Buffer | undefined> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      void reader.cancel().catch(() => {});
      return undefined;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/**
 * Pass a stable, opaque userId from your server-side auth, never from the request.
 * The caller chooses the report ID before its first POST and keeps it for retries.
 */
export function handleReportRequest(request: Request, userId: string): Promise<Response> {
  return handle(request, userId, sampleClient, isReportInput);
}

const loadReader = (): Promise<typeof import("./result.mts")> =>
  import(new URL("./result.mts", import.meta.url).href);

// Bind once at startup. Choose the queue and its route in app code.
export async function bindReportWorker(
  directory: string,
  accepts: (value: unknown) => boolean,
  basePath = defaultPath,
) {
  if (typeof accepts !== "function") throw new TypeError("Supply an input validator.");
  if (typeof basePath !== "string" || !/^(?:\/[a-z0-9][a-z0-9-]*)+$/.test(basePath)) {
    throw new TypeError("Use a path like /reports without a trailing slash.");
  }
  const reader = await loadReader();
  const root = reader.workerDirectory(directory);
  const client: Client = await import(new URL("client.mjs", root).href);
  return (request: Request, userId: string) => handle(request, userId, client, accepts, directory, basePath);
}

async function handle(
  request: Request,
  userId: string,
  client: Client,
  accepts: (value: unknown) => boolean,
  directory?: string,
  basePath = defaultPath,
): Promise<Response> {
  // Without this check, callers with no user ID would all share one owner.
  if (typeof userId !== "string" || !userId.trim()) return reply(401, { error: "unauthenticated" });

  const pathname = new URL(request.url).pathname;
  const route = pathname.startsWith(basePath)
    && /^\/([a-z0-9][a-z0-9-]{0,63})(\/result|\/confirm)?$/.exec(pathname.slice(basePath.length));
  if (!route) return reply(404, { error: "not_found" });

  const [, reportId, suffix] = route;
  const download = suffix === "/result";
  const confirm = suffix === "/confirm";
  if (confirm && request.method !== "POST") {
    return reply(405, { error: "method_not_allowed" }, { allow: "POST" });
  }
  if (download && request.method !== "GET") {
    return reply(405, { error: "method_not_allowed" }, { allow: "GET" });
  }

  // The JSON array keeps the boundary between the two values unambiguous.
  const jobId = createHash("sha256").update(JSON.stringify([userId, reportId])).digest("hex");

  if (request.method === "GET") {
    const read = await client.readJobStatus(jobId);
    // The client does not separate a missing job from a failed read, so neither do we.
    // Another user's report gets this same reply.
    if (!read.ok) return reply(503, { error: "status_unavailable" });
    if (!download || read.receipt.status === "pending") return progress(read.receipt.status);

    const reader = await loadReader();
    const result = await reader.readResult(read.receipt, { directory });
    if (!result.ok) return reply(503, { error: "result_unavailable" });
    return new Response(result.bytes, {
      headers: {
        "cache-control": "no-store",
        "content-type": "application/json",
        "content-disposition": 'attachment; filename="report.json"',
        "x-content-type-options": "nosniff",
      },
    });
  }
  if (request.method !== "POST") {
    return reply(405, { error: "method_not_allowed" }, { allow: "GET, POST" });
  }
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get("content-type") ?? "")) {
    return reply(415, { error: "json_required" });
  }

  let input: Buffer | undefined;
  try {
    input = await readBody(request);
    if (!input) return reply(413, { error: "too_large" });
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(input);
    if (accepts(JSON.parse(text)) !== true) return reply(400, { error: "invalid_report" });
  } catch {
    return reply(400, { error: "invalid_report" });
  }

  // Older clients can still save. Never fall back to a save for confirmation.
  const submitOrCheck = confirm ? client.readJobStatusChecked : client.requestJobChecked ?? client.requestJob;
  if (!submitOrCheck) return reply(503, { error: "status_unavailable" });
  const saved = await submitOrCheck(jobId, input); // Compare the original bytes, including whitespace.
  if (saved.ok) {
    const location = `${basePath}/${reportId}`;
    if (confirm) return reply(200, { status: saved.receipt.status }, { location });
    return progress(saved.receipt.status, { location });
  }
  if (saved.outcome === "conflict") return reply(409, { error: "id_conflict" });
  if (confirm) return reply(503, { error: "status_unavailable" });
  return reply(503, { error: saved.outcome === "unknown" ? "save_unknown" : "not_saved" });
}
