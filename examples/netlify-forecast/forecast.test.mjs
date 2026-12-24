// Each invocation runs in a new Node process. Only the synthetic app, Blobs and
// service data travel between processes. No credentials or network are needed.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { forecast } from "./forecast.mjs";
import job from "./jobs/stock-year.ts";

// Synthetic deadlines below deliberately say nothing about production key retention.
const now = Date.parse("2030-01-01T00:00:00Z");
const id = "spring";
const runId = "run_" + "5".repeat(32);
const input = { seed: 41, reserve: 100, years: 1000 };
const plan = {
  owner: "shop", id, input, workspaceId: "ws_" + "1".repeat(32), projectId: "prj_" + "2".repeat(32),
  environment: "development", versionId: "ver_" + "3".repeat(32), digest: "4".repeat(64),
  maxCreditMicroUsd: 186000, startBefore: now + 120000, retryBefore: now + 90000,
};

function invoke(state, action = "read") {
  const data = execFileSync(process.execPath, [import.meta.filename, "--invoke"], {
    input: JSON.stringify({ state, action }), env: {}, timeout: 10000,
  });
  const { saved, calls, result } = JSON.parse(data);
  Object.assign(state, saved, { calls });
  return result;
}

if (process.argv[2] === "--invoke") {
  const { state: f, action } = JSON.parse(readFileSync(0, "utf8"));
  Date.now = () => now + (f.elapsed ?? 0);
  const calls = [], checks = [];
  const check = (actual, expected) => checks.push([actual, expected]);
  const store = {
    async getWithMetadata(key, options) {
      check([key, options], [id, { type: "json", consistency: "strong" }]);
      return structuredClone(f.entry ?? null);
    },
    async setJSON(key, data, guard) {
      check(key, id);
      check(guard, f.entry ? { onlyIfMatch: f.entry.etag } : { onlyIfNew: true });
      if (f.race || (f.dropReceipt && data.runId)) return { modified: false };
      const etag = String((f.writes ?? 0) + 1);
      f.writes = Number(etag);
      f.entry = { data: structuredClone(data), etag };
      return { modified: true, etag };
    },
  };

  const read = action === "read";
  globalThis.fetch = async (url, init) => {
    const req = new Request(url, init);
    check(new URL(req.url).origin, "https://primitivesystems.dev");
    check(req.headers.get("authorization"), read ? "Bearer fixture-read" : "Bearer fixture-run");
    const call = req.method + " " + new URL(req.url).pathname;
    calls.push(call);
    const { name, timeoutSeconds, maxAttempts } = job;
    const version = { name, timeoutSeconds, maxAttempts, active: true, id: plan.versionId, digest: plan.digest };
    switch (call) {
      case "GET /v1/me": return Response.json({
        backend: "aws", workspaceId: plan.workspaceId, projectId: f.project ?? plan.projectId,
        environment: plan.environment, scopes: read ? ["read"] : ["read", "run"],
      });
      case "POST /v1/estimates":
        check(await req.json(), { timeoutSeconds, maxAttempts });
        return Response.json({ reservedSeconds: 1860, maxCreditMicroUsd: 186000 });
      case "GET /v1/usage": return Response.json({
        availableSeconds: 2000, remainingProjectSeconds: 2000, currency: "USD",
      });
      case "GET /v1/jobs": return Response.json({ items: [
        { name, activeVersionId: f.version ?? version.id, versions: [version] },
      ] });
      case "POST /v1/jobs/stock-year/runs": {
        const key = req.headers.get("idempotency-key");
        const body = await req.text();
        check([key, body, f.entry.data.runId], [f.entry.data.key, JSON.stringify({ input }), null]);
        (f.posts ??= []).push({ key, body });
        if (f.dropBefore) throw Error("lost before acceptance");
        let run = (f.runs ??= []).find(r => r.key === key);
        if (!run) {
          const output = await job.run(job.input.parse(JSON.parse(body).input), { signal: new AbortController().signal });
          run = { key, output, receipt: { id: runId, job: name, versionId: version.id, status: "queued",
            createdAt: new Date(now).toISOString(), statusUrl: "/v1/runs/" + runId } };
          f.runs.push(run);
        }
        if (f.dropAfter) throw Error("lost after acceptance");
        if (f.activated) run.receipt.versionId = "other";
        return Response.json(run.receipt, { status: 202 });
      }
      case "GET /v1/runs/" + runId:
        return Response.json({ ...f.runs[0].receipt, status: f.status ?? "succeeded", output: f.runs[0].output,
          error: null, lineage: null, artifacts: [], costMicroUsd: 6000,
          attempts: [{ id: "attempt", exitCode: 0 }], contentExpiresAt: new Date(now + 86400000).toISOString() });
      case "GET /v1/runs/" + runId + "/evidence":
        return Response.json({ runId, backend: "aws", status: "succeeded", attemptCount: 1, costMicroUsd: 6000,
          attempts: [{ id: f.mismatch ? "other" : "attempt", exitCode: 0 }], artifacts: [] });
      default: check(call, "unexpected SDK request"); throw Error();
    }
  };
  let grants = 0;
  const authorize = async (_request, key, verb) => {
    check([key, verb], [id, action]);
    if ((f.revoke && grants++ > 0) || (verb === "retry" && !f.allowRetry)) return null;
    return { ...plan, ...f.change };
  };
  const request = new Request("https://example.invalid/api/forecasts/" + id, read ? {} :
    { method: "POST", headers: { "x-forecast-action": action }, body: f.body });
  const response = await forecast(request, { params: { id } }, {
    store, authorize, apiKey: read ? "fixture-read" : "fixture-run",
  });
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  for (const [actual, expected] of checks) assert.deepEqual(actual, expected);
  process.stdout.write(JSON.stringify({ saved: f, calls, result: [response.status, await response.json()] }));
} else {
  test("check input and cancellation independently of the HTTP path", async () => {
    assert.throws(() => job.input.parse({ ...input, owner: "different" }));
    assert.throws(() => job.input.parse({ ...input, years: 100000001 }));
    await assert.rejects(job.run(input, { signal: AbortSignal.abort() }), { name: "AbortError" });
    const result = await job.run({ ...input, reserve: 3650 }, { signal: new AbortController().signal });
    assert.equal(result.stockouts, 0);
  });

  test("lose a receipt, check without creating, then recover one run with separate permission", () => {
    const f = { dropAfter: true };
    assert.deepEqual(invoke(f, "start"), [503, { state: "unknown" }]);
    assert.equal(f.posts.length, 1);
    assert.equal(f.entry.data.runId, null);
    assert.deepEqual(invoke(f), [409, { state: "unknown" }]);
    assert.deepEqual(f.calls, []);
    assert.deepEqual(invoke(f, "start"), [409, { state: "blocked" }]);
    assert.equal(invoke(f, "retry")[0], 404);
    f.dropAfter = false;
    f.allowRetry = true;
    assert.deepEqual(invoke(f, "retry"), [202, { state: "accepted" }]);
    assert.equal(f.posts.length, 2);
    assert.deepEqual(f.posts[0], f.posts[1]);
    assert.equal(f.runs.length, 1);
    assert.equal(invoke(f, "start")[0], 202);
    assert.deepEqual(f.calls, []);
    f.elapsed = 20 * 60000; // Fast-forward the app clock past the launch deadline.
    assert.deepEqual(invoke(f), [200, { state: "ready", result: { years: 1000, stockouts: 379 } }]);
    assert.deepEqual(f.calls, ["GET /v1/me", "GET /v1/runs/" + runId, "GET /v1/runs/" + runId + "/evidence"]);
  });

  test("an approved retry can start the first billable run", () => {
    const f = { dropBefore: true };
    assert.equal(invoke(f, "start")[0], 503);
    assert.equal(f.runs, undefined);
    f.dropBefore = false;
    f.allowRetry = true;
    assert.equal(invoke(f, "retry")[0], 202);
    assert.deepEqual(f.posts[0], f.posts[1]);
    assert.equal(f.runs.length, 1);
  });

  test("refuse unknown retention, changed input or target, expired permission and a second retry", () => {
    for (const change of [{ retryBefore: null }, { retryBefore: now + 600000 }, {}]) {
      const f = { dropAfter: true, change, allowRetry: true };
      assert.equal(invoke(f, "start")[0], 503);
      f.elapsed = change.retryBefore ? 130000 : 91000;
      assert.equal(invoke(f, "retry")[0], 409);
      assert.deepEqual(f.calls, []);
    }
    const f = { dropAfter: true, allowRetry: true };
    invoke(f, "start");
    for (const change of [{ input: { ...input, seed: 42 } }, { projectId: "other" }, { retryBefore: now + 600000 }]) {
      const conflict = { ...f, change };
      assert.deepEqual(invoke(conflict, "retry"), [409, { state: "changed" }]);
      assert.deepEqual(conflict.calls, []);
    }
    assert.equal(invoke(f, "retry")[0], 503);
    assert.equal(invoke(f, "retry")[0], 409);
    assert.equal(f.posts.length, 2);
  });

  test("withhold the result across owners, projects, revocation and inconsistent evidence", () => {
    const f = {};
    assert.equal(invoke(f, "start")[0], 202);
    assert.deepEqual(invoke({ ...f, status: "running" }), [200, { state: "pending" }]);
    assert.deepEqual(invoke({ ...f, change: { owner: "another" } }), [404, { state: "missing" }]);
    assert.deepEqual(invoke({ ...f, project: "other" }), [409, { state: "stopped" }]);
    assert.deepEqual(invoke({ ...f, revoke: true }), [404, { state: "missing" }]);
    assert.deepEqual(invoke({ ...f, mismatch: true }), [503, { state: "unknown" }]);
    f.runs[0].output.reserve++;
    assert.deepEqual(invoke(f), [409, { state: "unverified" }]);
  });

  test("preserve uncertainty on a failed receipt write and stop after a version race", () => {
    const f = { dropReceipt: true, allowRetry: true };
    assert.deepEqual(invoke(f, "start"), [409, { state: "check_status" }]);
    assert.deepEqual(invoke(f), [409, { state: "unknown" }]);
    delete f.entry.data.key;
    assert.deepEqual(invoke(f, "retry"), [409, { state: "blocked" }]);
    assert.equal(f.posts.length, 1);

    const changed = { activated: true };
    assert.deepEqual(invoke(changed, "start"), [409, { state: "stopped" }]);
    assert.equal(changed.entry.data.runId, runId);
    assert.deepEqual(invoke(changed), [409, { state: "stopped" }]);
    assert.deepEqual(changed.calls, []);
  });

  test("no submission if the caller supplies input, the hold exceeds budget or a competing writer wins", () => {
    for (const f of [{ body: "{}" }, { change: { maxCreditMicroUsd: 185999 } },
      { race: true }, { version: "different" }, { elapsed: 130000 }]) {
      assert.ok(invoke(f, "start")[0] >= 400);
      assert.equal(f.posts, undefined);
    }
  });
}
