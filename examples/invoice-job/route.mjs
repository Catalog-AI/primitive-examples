// POST /invoices saves a job and returns 202. GET /invoices/:id reads its progress.
// POST /invoices/requests/confirm checks a lost POST reply without saving anything.
// Keep this file beside report.mts. Run first-job/worker.mjs as a separate process.
import { hash } from "node:crypto";
import { checkJobInput } from "./first-job/check-job-input.mjs";
import { readJobResult, readJobStatus, readJobStatusChecked, requestJobChecked } from "./first-job/client.mjs";

const path = "/invoices";
// Two segments, so this can never match an invoice ID.
const confirmPath = `${path}/requests/confirm`;
const maxBytes = 16_384;
const maxAmounts = 1_000;
const maxCents = 100_000_000;
const safeId = /^[a-z0-9][a-z0-9-]{0,63}$/;

const reply = (status, body, headers) =>
  Response.json(body, { status, headers: { ...headers, "cache-control": "no-store" } });

// Two owners can use the same ID. The JSON array keeps the two values distinct.
const queueId = (owner, id) => hash("sha256", JSON.stringify([owner, id]));

/** Pass a stable owner ID from your server auth. Never take it from the request. */
export async function handleInvoiceRequest(request, owner) {
  if (typeof owner !== "string" || !owner.trim()) return reply(401, { error: "unauthenticated" });

  const { pathname } = new URL(request.url);
  if (pathname === path || pathname === confirmPath) {
    if (request.method === "POST") return pathname === path ? submit(request, owner) : confirm(request, owner);
    return reply(405, { error: "method_not_allowed" }, { allow: "POST" });
  }
  const id = pathname.startsWith(`${path}/`) ? pathname.slice(path.length + 1) : "";
  if (!safeId.test(id)) return reply(404, { error: "not_found" });
  if (request.method === "GET") return poll(owner, id);
  return reply(405, { error: "method_not_allowed" }, { allow: "GET" });
}

// Both POST routes use this, so a check compares exactly what a submission saves.
async function readJob(request, owner) {
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get("content-type") ?? "")) {
    return { refused: reply(415, { error: "json_required" }) };
  }
  let job;
  try {
    const bytes = await readBody(request);
    if (!bytes) return { refused: reply(413, { error: "too_large" }) };
    job = parseJob(bytes);
  } catch {
    // Give every malformed body the same reply without repeating its contents.
  }
  if (!job) return { refused: reply(400, { error: "invalid_invoice" }) };

  // The same amounts always produce the same bytes, so a retry finds the same job.
  const input = Buffer.from(JSON.stringify(job.cents));
  return { key: queueId(owner, job.id), input, statusUrl: `${path}/${job.id}` };
}

async function submit(request, owner) {
  const { refused, key, input, statusUrl } = await readJob(request, owner);
  if (refused) return refused;
  const saved = await requestJobChecked(key, input);
  if (!saved.ok) {
    // Never use a status lookup to guess which request was saved.
    if (saved.outcome === "conflict") return reply(409, { error: "id_conflict" });
    return reply(503, { error: "save_unknown" });
  }
  return reply(202, { statusUrl }, { location: statusUrl });
}

// Read only. Never submit work or return a result. The worker can verify the saved result internally.
async function confirm(request, owner) {
  const { refused, key, input, statusUrl } = await readJob(request, owner);
  if (refused) return refused;
  const found = await readJobStatusChecked(key, input);
  if (!found.ok) {
    if (found.outcome === "conflict") return reply(409, { error: "id_conflict" });
    // A missing job and an unreadable queue look the same.
    return reply(503, { error: "status_unknown" });
  }
  return reply(200, { statusUrl, status: found.receipt.status }, { location: statusUrl });
}

async function poll(owner, id) {
  const read = await readJobStatus(queueId(owner, id));
  if (read.ok && read.receipt.status === "pending") return reply(202, { status: "pending" });
  const saved = read.ok ? await readJobResult(read.receipt) : read;
  const { count, total } = saved.value ?? {};
  // A missing job, another owner's job and a failed read all look the same.
  if (!Number.isSafeInteger(count) || !Number.isSafeInteger(total)) {
    return reply(503, { status: "unknown" });
  }
  return reply(200, { status: "succeeded", result: { count, total } });
}

// Count the bytes as they arrive. Returning early cancels the rest of the stream.
async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > maxBytes) return;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function parseJob(bytes) {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  // JSON.parse keeps only the last occurrence of a repeated id or cents field.
  if (!checkJobInput(Buffer.from(text)).ok) return;
  const { id, cents, ...extra } = JSON.parse(text, exactNumber);
  if (Object.keys(extra).length || typeof id !== "string" || !safeId.test(id)) return;
  if (!Array.isArray(cents) || !cents.length || cents.length > maxAmounts) return;
  if (!cents.every((n) => Number.isInteger(n) && n >= 0 && n <= maxCents)) return;
  return { id, cents };
}

// JSON.parse can round 1.00000000000000000001 to 1. Accept only plainly written numbers.
function exactNumber(_key, value, { source }) {
  if (typeof value === "number" && String(value) !== source) throw new Error("Inexact number");
  return value;
}
