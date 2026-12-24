// A Fetch handler for a report whose input already lives on the server.
// Keep beside first-job/ in the app root. Set request deadlines in the app.
// After a lost reply, check with GET against the original disk. Never retry
// a write just because the request or its outcome is unknown.
import { readJobResult, readJobStatusChecked, requestJobChecked } from "./first-job/client.mjs";

/**
 * Check the session, owner and report revision on every call. For "save", also check CSRF.
 * Return null to refuse. Treat any ID in the URL as a claim to check, never as proof of access.
 *
 * key: globally unique and stable for one owner, report and revision. Use 1-64 letters, digits, ".", "_"
 *   or "-", starting with a letter or digit. For example, a random ID stored with the revision.
 * input: the exact validated UTF-8 JSON bytes stored with the approved revision.
 *
 * Don't change data here or read the request body. A finished report triggers a second "read"
 * call, even during a POST. Recheck access at that point.
 *
 * @typedef {{ key: string, input: Uint8Array }} ApprovedReport
 * @typedef {(request: Request, action: "save" | "read") => Promise<ApprovedReport | null>} LookupReport
 */

const reply = (code, status, extra, headers) =>
  Response.json({ status, ...extra }, {
    status: code,
    headers: { ...headers, "cache-control": "private, no-store" },
  });
const unknown = () => reply(503, "unknown");

/** @param {LookupReport} lookup @returns {(request: Request) => Promise<Response>} */
export function createReportHandler(lookup) {
  if (typeof lookup !== "function") throw new TypeError("Expected a lookup function.");

  return async function handleReport(request) {
    const save = request.method === "POST";
    if (!save && request.method !== "GET") {
      return reply(405, "method_not_allowed", {}, { allow: "GET, POST" });
    }
    try {
      // A server may supply a stream even for an empty POST.
      if (save && await hasBody(request)) return reply(400, "body_not_allowed");

      const job = await approve(lookup, request, save ? "save" : "read");
      if (!job) return reply(404, "not_found");

      // Both calls match the key to these exact bytes. A plain status lookup would not.
      const found = await (save ? requestJobChecked : readJobStatusChecked)(job.key, job.input);
      if (!found.ok) return found.outcome === "conflict" ? reply(409, "conflict") : unknown();
      if (found.receipt.status === "pending") return reply(202, "pending");

      const saved = await readJobResult(found.receipt);
      const result = saved.ok ? checkReport(saved.value) : undefined;
      if (!result) return unknown();

      // Access or the revision may have changed during the read. Don't return a stale result.
      const current = await approve(lookup, request, "read");
      if (!current) return reply(404, "not_found");
      if (current.key !== job.key || !current.input.equals(job.input)) return unknown();
      return reply(200, "succeeded", { result });
    } catch {
      // Lookup errors can hold private details, so never return them.
      return unknown();
    }
  };
}

async function approve(lookup, request, action) {
  const found = await lookup(request, action);
  if (!found) return null;
  const { key, input } = found;
  if (typeof key !== "string" || !(input instanceof Uint8Array) || input.length > 262144) {
    throw new TypeError("Invalid approved report");
  }
  // Copy the bytes so later changes to the caller's buffer can't alter this request.
  const bytes = Buffer.from(input);
  const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  const ms = n => Number.isFinite(n) && n >= 0;
  if (typeof value?.region !== "string" || !value.region.trim() || !ms(value.budgetMs) ||
      !Array.isArray(value.durationsMs) || !value.durationsMs.length || !value.durationsMs.every(ms)) {
    throw new TypeError("Invalid approved sample");
  }
  return { key, input: bytes };
}

// Some servers give an empty POST a stream, so look for actual bytes.
async function hasBody(request) {
  if (request.bodyUsed) return true;
  for await (const chunk of request.body ?? []) if (chunk.byteLength) return true;
  return false;
}

// Matches buildReport in src/report.ts. Change both together.
function checkReport(value) {
  const { region, requests, p95Ms, overBudget, ...extra } = value ?? {};
  if (Object.keys(extra).length || typeof region !== "string" || !region.trim()) return;
  if (!Number.isSafeInteger(requests) || requests < 1) return;
  if (!Number.isFinite(p95Ms) || p95Ms < 0) return;
  if (!Number.isSafeInteger(overBudget) || overBudget < 0 || overBudget > requests) return;
  return { region, requests, p95Ms, overBudget };
}
