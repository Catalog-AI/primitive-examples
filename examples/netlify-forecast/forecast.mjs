import { randomUUID } from "node:crypto";
import { isDeepStrictEqual as same } from "node:util";
import { Jobs } from "@primitivesystemsdev/sdk";
import job from "./jobs/stock-year.ts";

const baseUrl = "https://primitivesystems.dev";
const timeoutMs = 5000;
const hasEtag = entry => typeof entry?.etag === "string" && entry.etag.length > 0;
const isRun = id => typeof id === "string" && /^run_[a-f0-9]{32}$/.test(id);
const before = deadline => Number.isSafeInteger(deadline) && Date.now() + timeoutMs < deadline;
const reply = (status, state, result) => Response.json({ state, result }, {
  status, headers: { "Cache-Control": "private, no-store" },
});
const forPlan = (run, plan) => isRun(run.id) && Number.isFinite(Date.parse(run.createdAt)) &&
  run.job === job.name && run.versionId === plan.versionId && run.statusUrl === "/v1/runs/" + run.id;

async function preflight(jobs, plan) {
  const { name, timeoutSeconds, maxAttempts } = job;
  const quote = await jobs.estimate({ timeoutSeconds, maxAttempts });
  const usage = await jobs.usage();
  const matches = (await jobs.jobs.list()).items.filter(item => item.name === name);
  const active = matches[0]?.versions.filter(v => v.active === true);
  const version = active?.[0];
  return matches.length === 1 && matches[0].activeVersionId === plan.versionId &&
    active.length === 1 && version.id === plan.versionId && version.name === name &&
    version.digest === plan.digest && version.timeoutSeconds === timeoutSeconds &&
    version.maxAttempts === maxAttempts && usage.currency === "USD" &&
    Number.isSafeInteger(quote.maxCreditMicroUsd) && quote.maxCreditMicroUsd > 0 &&
    quote.maxCreditMicroUsd <= plan.maxCreditMicroUsd && quote.reservedSeconds === timeoutSeconds + 60 &&
    [usage.availableSeconds, usage.remainingProjectSeconds].every(n =>
      Number.isSafeInteger(n) && n >= quote.reservedSeconds);
}

// authorize returns the app's immutable record only for the current owner and action.
// The browser supplies the request ID and action, never job parameters or a credential.
export async function forecast(request, { params }, { store, authorize, apiKey }) {
  try {
    const id = params.id;
    const read = request.method === "GET";
    const action = read ? "read" : request.headers.get("x-forecast-action");
    if (!read && request.method !== "POST") return reply(405, "unsupported");
    if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(id) || request.body !== null ||
        (!read && !["start", "retry"].includes(action))) return reply(400, "invalid");

    async function load() {
      const grant = await authorize(request, id, action);
      if (!grant || grant.id !== id || typeof grant.owner !== "string" || !grant.owner) return null;
      const { owner, workspaceId, projectId, environment, versionId, digest,
        startBefore, retryBefore = null, maxCreditMicroUsd } = grant;
      return { id, owner, baseUrl, workspaceId, projectId, environment, job: job.name, versionId,
        digest, startBefore, retryBefore, maxCreditMicroUsd, input: job.input.parse(grant.input) };
    }
    const plan = await load();
    if (!plan) return reply(404, "missing");
    const entry = await store.getWithMetadata(id, { consistency: "strong", type: "json" });
    const row = entry?.data;
    if (entry && row?.plan?.owner !== plan.owner) return reply(404, "missing");
    if (entry && !same(row.plan, plan)) return reply(409, "changed");
    if (!entry && action !== "start") return reply(404, "missing");
    if (row && (row.stopped || (row.runId !== null && !isRun(row.runId)))) return reply(409, "stopped");
    if (read && !row.runId) return reply(409, "unknown");
    if (!read && row?.runId) return reply(202, "accepted");

    const retry = action === "retry";
    const permitted = () => before(plan.startBefore) && (!retry || before(plan.retryBefore));
    if (!read && (!permitted() || (entry && !retry))) return reply(409, "blocked");
    if (retry && (row.retried !== false || !hasEtag(entry) || typeof row.key !== "string" ||
        !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(row.key))) return reply(409, "blocked");
    if (!apiKey || !plan.workspaceId || !plan.projectId || !plan.environment ||
        !plan.versionId || !/^[a-f0-9]{64}$/.test(plan.digest) ||
        !Number.isSafeInteger(plan.maxCreditMicroUsd)) return reply(503, "unavailable");
    const jobs = new Jobs({ apiKey, baseUrl, retries: 0, timeoutMs });
    const me = await jobs.me();
    if (me.workspaceId !== plan.workspaceId || me.projectId !== plan.projectId ||
        me.environment !== plan.environment || me.backend !== "aws" ||
        !same(me.scopes.toSorted(), read ? ["read"] : ["read", "run"])) return reply(409, "stopped");

    if (read) {
      const { run, verify } = await jobs.runs.snapshot(row.runId);
      if (run.id !== row.runId || run.createdAt !== row.createdAt || !forPlan(run, plan) ||
          run.lineage !== null) return reply(409, "stopped");
      if (["queued", "starting", "running", "retry_wait"].includes(run.status)) return reply(200, "pending");
      if (run.status !== "succeeded" || run.error !== null || run.artifacts.length ||
          run.attempts.length !== 1 || !Number.isSafeInteger(run.costMicroUsd) ||
          run.costMicroUsd < 0 || run.costMicroUsd > plan.maxCreditMicroUsd) return reply(409, "stopped");
      const { stockouts } = run.output;
      if (!same(run.output, { ...plan.input, stockouts }) || !Number.isInteger(stockouts) ||
          stockouts < 0 || stockouts > plan.input.years) return reply(409, "unverified");
      const evidence = await verify();
      if (!same(await load(), plan)) return reply(404, "missing");
      if (evidence.backend !== me.backend || !evidence.platformVerified ||
          evidence.costMicroUsd !== run.costMicroUsd || !same(evidence.attempts, run.attempts) ||
          !(Date.parse(run.contentExpiresAt) > Date.now())) return reply(409, "unverified");
      return reply(200, "ready", { years: plan.input.years, stockouts });
    }

    if (!await preflight(jobs, plan)) return reply(409, "stopped");
    // Only one start and one separately authorized recovery can win these writes.
    const claim = retry ? { ...row, retried: true } : { plan, key: randomUUID(), retried: false, runId: null };
    const guard = retry ? { onlyIfMatch: entry.etag } : { onlyIfNew: true };
    const saved = await store.setJSON(id, claim, guard);
    if (saved.modified !== true || !hasEtag(saved)) return reply(409, "check_status");
    if (!same(await load(), plan) || !permitted()) return reply(409, "blocked");
    const receipt = await jobs.runs.create(job.name, {
      input: job.input.parse(claim.plan.input), idempotencyKey: claim.key,
    });
    // An activation race may have selected another version. Preserve the ID and stop.
    const stopped = !forPlan(receipt, plan);
    const accepted = { ...claim, runId: receipt.id, createdAt: receipt.createdAt, stopped };
    const result = await store.setJSON(id, accepted, { onlyIfMatch: saved.etag });
    if (result.modified !== true) return reply(409, "check_status");
    return stopped ? reply(409, "stopped") : reply(202, "accepted");
  } catch {
    return reply(503, "unknown");
  }
}
