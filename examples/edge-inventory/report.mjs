// Keep the approval and run ID in the app database between invocations.
// Pass a private, single-attempt Fetch transport. No ambient credentials or default transport.
import { assembleForecast } from "../assemble-forecast.mjs";
import manifest from "../../jobs/inventory-batch.json" with { type: "json" };

const { name, timeoutSeconds, maxAttempts } = manifest;
const headers = { "Cache-Control": "private, no-store" };
const empty = status => new Response(null, { status, headers });
const matches = (value, pattern) => typeof value === "string" && pattern.test(value);
const uuid = value => matches(value, /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
const runId = value => matches(value, /^run_[a-f0-9]{32}$/);
const check = ok => { if (!ok) throw Error("Cannot confirm this export"); };

async function plan(row) {
  check(matches(row.workspace_id, /^ws_[a-f0-9]{32}$/) && matches(row.project_id, /^prj_[a-f0-9]{32}$/) &&
    matches(row.version_id, /^ver_[a-f0-9]{32}$/) && matches(row.bundle_sha256, /^[a-f0-9]{64}$/));
  // jsonb can reorder object keys. Serialize only approved fields, in a fixed order.
  check(Array.isArray(row.inputs) && row.inputs.length <= 120);
  const inputs = row.inputs.map(({ seed, stock, trials }) => ({ seed, stock, trials }));
  const batch = { version: row.version_id, inputs, chunkSize: inputs.length };
  assembleForecast(batch, []); // Validate bounds before sending.
  const body = JSON.stringify({ input: { inputs } });
  const source = JSON.stringify([row.id, row.owner_id, row.workspace_id, row.project_id,
    row.version_id, row.bundle_sha256, name, body]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(source));
  const binding = Array.from(new Uint8Array(digest), v => v.toString(16).padStart(2, "0")).join("");
  if (row.request_sha256 !== null) check(row.request_sha256 === binding);
  return { body, batch, binding };
}

async function api({ send, token }, path, body, key) {
  check(matches(token, /^\S+$/));
  const headers = new Headers({ Accept: "application/json", Authorization: "Bearer " + token });
  if (body) headers.set("Content-Type", "application/json");
  if (key) headers.set("Idempotency-Key", key);
  const reply = await send("https://primitivesystems.dev/v1" + path, {
    method: body ? "POST" : "GET", body, headers, redirect: "error", signal: AbortSignal.timeout(5000),
  });
  if (!reply.ok) {
    await reply.body?.cancel();
    throw Error("Unexpected response");
  }
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0, text = "";
  for await (const part of reply.body) {
    size += part.byteLength;
    check(size <= 512 * 1024);
    text += decoder.decode(part, { stream: true });
  }
  return JSON.parse(text + decoder.decode());
}

function schema(value) {
  return JSON.stringify(value, (_, v) => v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
}

async function review(client, row) {
  const target = (await api(client, "/jobs")).items.find(job => job.name === name);
  const active = target?.versions.find(v => v.id === row.version_id);
  check(target?.activeVersionId === row.version_id && active?.active === true && active.name === name &&
    active.digest === row.bundle_sha256 && active.timeoutSeconds === timeoutSeconds &&
    active.maxAttempts === maxAttempts && schema(active.inputSchema) === schema(manifest.inputSchema));
  const quote = await api(client, "/estimates", JSON.stringify({ timeoutSeconds, maxAttempts }));
  const usage = await api(client, "/usage");
  const { reservedSeconds, microUsdPerSecond, maxCreditMicroUsd } = quote;
  check([reservedSeconds, microUsdPerSecond, maxCreditMicroUsd, row.ceiling_micro_usd,
    usage.availableSeconds, usage.remainingProjectSeconds].every(n => Number.isSafeInteger(n) && n > 0) &&
    usage.currency === "USD" && usage.microUsdPerSecond === microUsdPerSecond &&
    reservedSeconds === (timeoutSeconds + 60) * maxAttempts &&
    Math.min(usage.availableSeconds, usage.remainingProjectSeconds) >= reservedSeconds &&
    maxCreditMicroUsd === microUsdPerSecond * reservedSeconds && maxCreditMicroUsd <= row.ceiling_micro_usd);
}

export function createInventoryHandler(withSupabase, { send, readToken, submitToken }) {
  return withSupabase({ auth: "user" }, (req, ctx) => {
    const token = req.method === "POST" ? submitToken : readToken;
    return handle(req, ctx, { send, token });
  });
}

async function handle(req, ctx, client) {
  const viewer = ctx.userClaims?.id;
  if (ctx.authMode !== "user" || !uuid(viewer)) return empty(401);
  if (!["GET", "POST"].includes(req.method)) return empty(405);
  const query = new URL(req.url).searchParams;
  const id = query.get("id");
  if (!uuid(id) || query.size !== 1) return empty(400); // Ignore any body. Inputs come from the approved row.

  // supabaseAdmin bypasses RLS. Scope every read and conditional write to the caller.
  const table = () => ctx.supabaseAdmin.from("inventory_exports");
  const owned = q => q.eq("owner_id", viewer).eq("id", id).eq("revoked", false);
  const one = async q => {
    const { data, error } = await q.abortSignal(AbortSignal.timeout(5000)).maybeSingle();
    check(!error);
    return data;
  };
  const load = () => one(owned(table().select()));
  const update = values => owned(table().update(values)).is("run_id", null);
  const submit = req.method === "POST";
  let attempted = false;
  try {
    const row = await load();
    if (!row) return empty(404);
    const { batch, binding, body } = await plan(row);
    if (row.run_id) {
      check(runId(row.run_id) && row.request_sha256 === binding);
      if (submit) return empty(202);
    } else if (!submit || !uuid(row.permit_id) || !(Date.parse(row.approved_until) > Date.now())) {
      return empty(409);
    }
    const me = await api(client, "/me");
    check(me.workspaceId === row.workspace_id && me.projectId === row.project_id &&
      me.environment === "development" && Array.isArray(me.scopes) &&
      me.scopes.includes("read") && me.scopes.length === (submit ? 2 : 1) && (!submit || me.scopes.includes("run")));

    if (submit) {
      await review(client, row);
      // Consume one permit before the first possible charge, even if this invocation disappears.
      const claim = await one(update({ permit_id: null, attempt_id: row.permit_id, request_sha256: binding })
        .eq("permit_id", row.permit_id).gt("approved_until", new Date().toISOString()).select());
      if (!claim) return empty(409);
      attempted = true;
      check(claim.permit_id === null && claim.attempt_id === row.permit_id && claim.request_sha256 === binding &&
        claim.ceiling_micro_usd === row.ceiling_micro_usd && (await plan(claim)).binding === binding &&
        Date.parse(claim.approved_until) > Date.now());
      const receipt = await api(client, "/jobs/" + name + "/runs", body, "inventory-batch/" + id);
      check(runId(receipt.id) && receipt.job === name && receipt.versionId === row.version_id);
      const saved = await one(update({ run_id: receipt.id }).eq("attempt_id", row.permit_id)
        .is("permit_id", null).eq("request_sha256", binding).select());
      return empty(saved ? 202 : 409);
    }

    const run = await api(client, "/runs/" + row.run_id);
    check(run.id === row.run_id && run.job === name && run.versionId === row.version_id);
    if (["queued", "starting", "running", "retry_wait", "cancel_requested"].includes(run.status)) return empty(202);
    if (["failed", "timed_out", "cancelled"].includes(run.status)) return empty(409);
    check(run.status === "succeeded" && typeof run.finishedAt === "string" && Number.isFinite(Date.parse(run.finishedAt)));
    const expires = run.contentExpiresAt === undefined ? Infinity : Date.parse(run.contentExpiresAt);
    check(!Number.isNaN(expires));
    if (expires <= Date.now()) return empty(410);
    const result = assembleForecast(batch, [{ start: 0, version: run.versionId, rows: run.output.rows }]);
    check(result.complete);
    const lines = result.rows.map(r => [r.index, r.stock, r.trials, r.stockouts, r.totalShortfall].join(","));
    const current = await load();
    if (!current || current.run_id !== run.id || current.request_sha256 !== binding ||
        (await plan(current)).binding !== binding) return empty(404);
    if (expires <= Date.now()) return empty(410);
    return new Response("position,stock,trials,stockouts,total_shortfall\n" + lines.join("\n") + "\n", {
      headers: { ...headers, "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="inventory.csv"' },
    });
  } catch {
    return empty(attempted ? 409 : 503);
  }
}
