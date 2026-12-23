// Server only. A trusted approval binds an ordered snapshot to a known-good PDF.
// Preparation does no I/O. A download can only read an existing run.
import { hash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { PDFDocument } from "pdf-lib/dist/pdf-lib.esm.js";
import job, { parse } from "./jobs/statements.ts";
import manifest from "./jobs/statements.json" with { type: "json" };

export const limits = Object.freeze({ timeoutSeconds: job.timeoutSeconds, maxAttempts: job.maxAttempts });
const sha = value => hash("sha256", value);
const positive = n => Number.isSafeInteger(n) && n > 0;
const matches = (value, pattern) => typeof value === "string" && pattern.test(value);
const hex = value => matches(value, /^[a-f0-9]{64}$/);
const time = value => typeof value === "string" ? Date.parse(value) : NaN;
const headers = { "Cache-Control": "private, no-store" };
const empty = status => new Response(null, { status, headers });

function project(approval, me, scopes) {
  return me.workspaceId === approval.workspaceId && me.projectId === approval.projectId &&
    me.environment === "development" && Array.isArray(me.scopes) &&
    me.scopes.length === scopes.length && scopes.every(scope => me.scopes.includes(scope));
}

function request(approval, snapshot) {
  const { origin, workspaceId, projectId, versionId, revision, inputSha256, pdfSha256, bytes } = approval;
  const text = JSON.stringify(parse(snapshot));
  if (typeof origin !== "string" || !/^https:\/\//.test(origin) || new URL(origin).origin !== origin ||
      !matches(workspaceId, /^ws_[a-f0-9]{32}$/) || !matches(projectId, /^prj_[a-f0-9]{32}$/) ||
      !matches(versionId, /^ver_[a-f0-9]{32}$/) || typeof revision !== "string" || !revision ||
      sha(text) !== inputSha256 || !hex(pdfSha256) || !positive(bytes) || bytes > 256 * 1024) {
    throw Error("Check the approved statement, project and reference PDF.");
  }
  const idempotencyKey = sha(JSON.stringify([
    job.name, origin, workspaceId, projectId, versionId, revision, inputSha256, pdfSha256, bytes,
  ]));
  return { input: JSON.parse(text), idempotencyKey };
}

// Persist these exact arguments before the first approved attempt. On uncertainty, preserve the original plan.
export function prepareStatement(approval, snapshot, { origin, me, target, estimate, usage }) {
  if (origin !== approval.origin || !project(approval, me, ["read", "run"])) {
    throw Error("Check the approved development project and sender.");
  }
  const active = target.versions.find(v => v.id === approval.versionId);
  if (target.name !== job.name || target.activeVersionId !== approval.versionId ||
      active?.active !== true || active.name !== job.name || !hex(approval.bundleSha256) ||
      active.digest !== approval.bundleSha256 || active.timeoutSeconds !== limits.timeoutSeconds ||
      active.maxAttempts !== limits.maxAttempts || !isDeepStrictEqual(active.inputSchema, manifest.inputSchema)) {
    throw Error("Check the approved statements version and manifest.");
  }
  const { reservedSeconds, microUsdPerSecond, maxCreditMicroUsd } = estimate;
  if (![reservedSeconds, microUsdPerSecond, maxCreditMicroUsd, approval.ceilingMicroUsd,
        usage.availableSeconds, usage.remainingProjectSeconds].every(positive) ||
      reservedSeconds !== (limits.timeoutSeconds + 60) * limits.maxAttempts ||
      Math.min(usage.availableSeconds, usage.remainingProjectSeconds) < reservedSeconds ||
      usage.currency !== "USD" || usage.microUsdPerSecond !== microUsdPerSecond ||
      maxCreditMicroUsd !== reservedSeconds * microUsdPerSecond ||
      maxCreditMicroUsd > approval.ceilingMicroUsd) {
    throw Error("Check capacity, estimate and approved credit hold.");
  }
  return { name: job.name, params: request(approval, snapshot) };
}

// Supply the read-only SDK, approval and saved submission from the server, never from the URL.
export async function hostedStatementResponse(jobs, approval, saved, loadApproved) {
  try {
    const snapshot = await loadApproved();
    if (!snapshot || !saved || sha(JSON.stringify(snapshot)) !== approval.inputSha256) return empty(404);
    const { input, idempotencyKey } = request(approval, snapshot);
    if (saved.idempotencyKey !== idempotencyKey) return empty(404);
    const receipt = saved.receipt;
    if (!receipt) return empty(409); // Unknown submission. No history search or retry here.
    if (jobs.baseUrl !== approval.origin || receipt.job !== job.name ||
        receipt.versionId !== approval.versionId || !matches(receipt.id, /^run_[a-f0-9]{32}$/)) return empty(503);

    if (!project(approval, await jobs.me(), ["read"])) return empty(503);

    const run = await jobs.runs.get(receipt.id);
    if (run.id !== receipt.id || run.versionId !== approval.versionId || run.job !== job.name) return empty(503);
    if (["queued", "starting", "running", "retry_wait", "cancel_requested"].includes(run.status)) return empty(202);
    if (["failed", "cancelled", "timed_out"].includes(run.status)) return empty(409);
    if (run.status !== "succeeded" || !Number.isFinite(time(run.finishedAt))) return empty(503);
    const contentExpiry = run.contentExpiresAt === undefined ? Infinity : time(run.contentExpiresAt);
    if (contentExpiry <= Date.now()) return empty(410);

    // The commit receipt is separate from the artifact ID of the successful attempt.
    const output = run.output;
    if (output?.pages !== input.sites.length || typeof output.receipt !== "string" || !output.receipt ||
        typeof output.artifactId !== "string" || !output.artifactId) return empty(503);
    const files = run.artifacts.filter(f => f.id === output.artifactId);
    if (files.length !== 1) return empty(503);
    const [file] = files;
    if (file.name !== "statements.pdf" || file.contentType !== "application/octet-stream" ||
        file.size !== approval.bytes || file.digest !== approval.pdfSha256) return empty(503);
    const expiry = Math.min(contentExpiry, time(file.expiresAt));
    if (!Number.isFinite(expiry)) return empty(503);
    if (expiry <= Date.now()) return empty(410);

    const bytes = await jobs.artifacts.downloadVerified(file);
    if (!(bytes instanceof Uint8Array) || bytes.byteLength !== approval.bytes ||
        sha(bytes) !== approval.pdfSha256) return empty(503);
    const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
    if (pdf.getPageCount() !== output.pages || pdf.getTitle() !== "Warehouse statement " + input.month) return empty(503);

    const current = await loadApproved();
    if (!current || sha(JSON.stringify(current)) !== approval.inputSha256) return empty(404);
    if (expiry <= Date.now()) return empty(410);
    return new Response(bytes, { headers: {
      ...headers, "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="statements.pdf"',
    } });
  } catch {
    return empty(503);
  }
}
