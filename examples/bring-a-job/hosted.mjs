// Server only. Authorize the owner before every call. Never accept the target,
// saved result, approval or storage key from an untrusted request body.
import { ok } from "node:assert/strict";
import { hash, randomUUID } from "node:crypto";
import { isDeepStrictEqual as same } from "node:util";
import { Jobs } from "@primitivesystemsdev/sdk";
import { parseJobInput, toStagedInput } from "../check-job-input.mjs";

const sha = data => hash("sha256", data);
const digest = value => sha(JSON.stringify(value));
const pending = ["queued", "starting", "running", "retry_wait", "cancel_requested"];
const terminal = ["succeeded", "failed", "timed_out", "cancelled"];
const valid = (pattern, value) => typeof value === "string" && pattern.test(value);

function requestInput(originalBytes, inputEnvelope) {
  const input = toStagedInput(parseJobInput(originalBytes), inputEnvelope);
  ok(Buffer.byteLength(JSON.stringify({ input })) <= 262144, "The hosted request must fit in 256 KiB.");
  return input;
}

async function connect(apiKey, target, submit) {
  const jobs = new Jobs({ baseUrl: target.baseUrl, apiKey, retries: 0 });
  const me = await jobs.me();
  ok(me.backend === target.backend && me.environment === target.environment &&
    me.workspaceId === target.workspaceId && me.projectId === target.projectId &&
    (me.expiresAt === null || Date.parse(me.expiresAt) > Date.now()));
  ok(same(me.scopes.toSorted(), ["read", "run"]) || (!submit && same(me.scopes, ["read"])));
  if (!submit) return jobs;

  const { timeoutSeconds, maxAttempts } = target;
  const quote = await jobs.estimate({ timeoutSeconds, maxAttempts });
  const usage = await jobs.usage();
  ok(quote.reservedSeconds === target.reservedSeconds && Number.isSafeInteger(quote.maxCreditMicroUsd) &&
    quote.maxCreditMicroUsd >= 0 && quote.maxCreditMicroUsd <= target.maxCreditMicroUsd &&
    usage.currency === "USD" && [usage.availableSeconds, usage.remainingProjectSeconds]
      .every(n => Number.isSafeInteger(n) && n >= quote.reservedSeconds));
  const matches = (await jobs.jobs.list()).items.filter(job => job.name === target.name);
  ok(matches.length === 1 && matches[0].activeVersionId === target.versionId);
  const active = matches[0].versions.filter(v => v.active === true);
  const [v] = active;
  ok(active.length === 1 && v.name === target.name && v.id === target.versionId &&
    v.digest === target.digest && v.timeoutSeconds === timeoutSeconds && v.maxAttempts === maxAttempts);
  return jobs;
}

function checkReceipt(receipt, target) {
  ok(valid(/^run_[0-9a-f]{32}$/, receipt.id) && receipt.job === target.name &&
    receipt.versionId === target.versionId && receipt.statusUrl === "/v1/runs/" + receipt.id &&
    typeof receipt.createdAt === "string" && Number.isFinite(Date.parse(receipt.createdAt)) &&
    [...pending, ...terminal].includes(receipt.status));
}

// store.get(owner, id) returns the exact saved text or null. store.swap must
// atomically replace that text (null = insert only) and commit before returning true.
export function stagedRun(store, owner, id, target) {
  ok(typeof owner === "string" && owner && typeof id === "string" && id);
  const { workspaceId, projectId, versionId, digest: bundle, name, maxCreditMicroUsd } = target;
  ok(valid(/^ws_[a-f0-9]{32}$/, workspaceId) && valid(/^prj_[a-f0-9]{32}$/, projectId) &&
    valid(/^ver_[a-f0-9]{32}$/, versionId) && valid(/^[a-f0-9]{64}$/, bundle) &&
    valid(/^[a-z][a-z0-9-]{0,30}$/, name) && name !== "calculation" &&
    Number.isSafeInteger(maxCreditMicroUsd) && maxCreditMicroUsd > 0);
  const { timeoutSeconds = 30 } = target;
  ok(Number.isSafeInteger(timeoutSeconds) && timeoutSeconds >= 30 && timeoutSeconds <= 3600,
    "Use a whole number of seconds from 30 to 3600.");
  const reservedSeconds = timeoutSeconds + 60;
  const scope = {
    baseUrl: "https://primitivesystems.dev", environment: "development", backend: "aws",
    workspaceId, projectId, versionId, digest: bundle, name,
    timeoutSeconds, maxAttempts: 1, reservedSeconds, maxCreditMicroUsd,
  };
  const swap = async (before, after) => (await store.swap(owner, id, before, JSON.stringify(after))) === true;

  async function load() {
    const text = await store.get(owner, id);
    const row = JSON.parse(text);
    ok(row.plan.owner === owner && row.plan.id === id && same(row.plan.scope, scope) &&
      (row.plan.inputEnvelope === undefined || row.plan.inputEnvelope === "items") &&
      row.reviewSha256 === digest(row.plan));
    return { text, row };
  }

  // No HTTP. Use the comparison and bundle digest you checked before deployment.
  async function prepare({ comparison, preview, originalBytes, savedResult }) {
    ok(Buffer.isBuffer(originalBytes));
    const { inputSha256, resultSha256, inputEnvelope } = comparison;
    ok(comparison.name === name && sha(originalBytes) === inputSha256 && savedResult != null);
    requestInput(originalBytes, inputEnvelope);
    const expected = JSON.stringify(savedResult);
    ok(Buffer.byteLength(expected) <= 65536, "The hosted inline JSON result must fit in 64 KiB.");
    ok(sha(expected) === resultSha256);
    ok(!JSON.parse(expected)?.artifactId, "This trial requires inline JSON. The SDK treats artifactId as a file reference.");
    ok(preview.schemaVersion === 1 && preview.backend === "local-process" &&
      preview.operation === "deploy" && preview.mode === "offline" && preview.status === "preview" &&
      preview.name === name && preview.digest === bundle && preview.entry === "jobs/" + name + ".ts" &&
      preview.timeoutSeconds === timeoutSeconds && preview.maxAttempts === scope.maxAttempts &&
      preview.files.length === 3);
    // Longer runs require the saved CLI 0.2.0 estimate as well as the live quote.
    if (timeoutSeconds > 30) {
      ok(preview.priceRevision === "usage-usd-1" && preview.reservedSeconds === reservedSeconds &&
        preview.maxCreditMicroUsd === reservedSeconds * 100 && preview.maxIncrementalMicroUsd === 0 &&
        preview.maxCreditMicroUsd <= maxCreditMicroUsd,
        "Check the offline estimate and credit limit for this timeout.");
    }
    for (const [file, sha256] of [[name + ".ts", comparison.entrySha256],
      [name + ".json", comparison.manifestSha256], ["calculation.ts", comparison.sourceSha256]]) {
      ok(valid(/^[a-f0-9]{64}$/, sha256) && preview.files.some(f => f.file === "jobs/" + file && f.digest === sha256));
    }
    const reviewed = { inputSha256, resultSha256 };
    if (inputEnvelope !== undefined) reviewed.inputEnvelope = inputEnvelope;
    const plan = { owner, id, scope, key: randomUUID(), ...reviewed };
    const reviewSha256 = digest(plan);
    ok(await swap(null, { status: "prepared", plan, reviewSha256 }), "Check the existing request.");
    return { ...scope, ...reviewed, reviewSha256 };
  }

  async function submit(apiKey, approvedSha256, originalBytes) {
    let status = "blocked";
    try {
      const { text, row } = await load();
      if (row.status !== "prepared") return { status: "check" };
      ok(approvedSha256 === row.reviewSha256 && Buffer.isBuffer(originalBytes) &&
        sha(originalBytes) === row.plan.inputSha256);
      const input = requestInput(originalBytes, row.plan.inputEnvelope);
      const jobs = await connect(apiKey, scope, true);
      const claimed = { ...row, status: "unknown" };
      if (!await swap(text, claimed)) return { status: "check" };
      // This is the only chargeable call. A crash leaves the committed claim in place.
      status = "unknown";
      const receipt = await jobs.runs.create(name, { input, idempotencyKey: row.plan.key });
      try {
        checkReceipt(receipt, scope);
      } catch {
        // Keep a usable identifier for the operator. Never use it to claim a match.
        if (valid(/^run_[0-9a-f]{32}$/, receipt?.id)) {
          await swap(JSON.stringify(claimed), { ...claimed, reconcileId: receipt.id });
        }
        return { status: "unknown" };
      }
      const { id: runId, createdAt } = receipt;
      const binding = digest([approvedSha256, runId, createdAt]);
      ok(await swap(JSON.stringify(claimed), { ...row, status: "accepted", runId, createdAt, binding }));
      return { status: "accepted", runId };
    } catch {
      return { status };
    }
  }

  // Read only the run bound to this request. No search, replay or new submission.
  async function check(apiKey, savedResult) {
    try {
      const { row } = await load();
      if (row.status === "prepared" || row.status === "unknown") return { status: row.status };
      ok(row.status === "accepted" && valid(/^run_[0-9a-f]{32}$/, row.runId) &&
        row.binding === digest([row.reviewSha256, row.runId, row.createdAt]));
      const expected = JSON.stringify(savedResult);
      ok(sha(expected) === row.plan.resultSha256);
      const jobs = await connect(apiKey, scope, false);
      const { run, verify } = await jobs.runs.snapshot(row.runId);
      checkReceipt(run, scope);
      ok(run.id === row.runId && run.createdAt === row.createdAt && run.lineage === null);
      if (pending.includes(run.status) && run.finishedAt === null) return { status: "pending" };
      ok(terminal.includes(run.status) && Date.parse(run.finishedAt) >= Date.parse(run.createdAt));
      if (run.status !== "succeeded") return { status: "failed" };
      if (run.usage.settledAt === null) return { status: "pending" };
      const expiresAt = run.contentExpiresAt === undefined ? Infinity : Date.parse(run.contentExpiresAt);
      ok(run.error === null && run.output != null && run.artifacts.length === 0 &&
        Number.isSafeInteger(run.costMicroUsd) && run.costMicroUsd >= 0 && run.costMicroUsd <= scope.maxCreditMicroUsd &&
        expiresAt > Date.now() &&
        run.usage.settlementCount === 1 && run.usage.reservedSeconds === scope.reservedSeconds &&
        Date.parse(run.usage.settledAt) >= Date.parse(run.createdAt) &&
        run.attempts.length === 1 && run.attempts[0].status === "succeeded" && run.attempts[0].launched === true);
      const evidence = await verify();
      ok(evidence.platformVerified && evidence.backend === scope.backend &&
        evidence.costMicroUsd === run.costMicroUsd && same(evidence.attempts, run.attempts) &&
        same(evidence.usage, run.usage) && evidence.artifacts.length === 0);
      const status = same(run.output, JSON.parse(expected)) ? "matched" : "different";
      // The result may have expired while we waited for evidence.
      ok(expiresAt > Date.now());
      return { status };
    } catch {
      return { status: "unverified" };
    }
  }
  return { prepare, submit, check };
}
