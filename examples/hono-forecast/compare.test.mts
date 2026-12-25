// Offline: real Hono, route and SDK. Fetch, storage, IDs and credentials are fixtures.
import assert from "node:assert/strict";
import { hash } from "node:crypto";
import test, { type TestContext } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { Hono } from "hono";
import { forecastTrial, type Query } from "../bring-a-job/forecast-route.ts";
import { hostedForecastRoutes } from "./hosted.mts";

const base = "https://primitivesystems.dev/v1";
const owner = "fixture-owner", requestId = "fixture-request", apiKey = "fixture";
const target = {
  workspaceId: "ws_" + "1".repeat(32), projectId: "prj_" + "2".repeat(32),
  versionId: "ver_" + "3".repeat(32), name: "measure", digest: "4".repeat(64), maxCreditMicroUsd: 9000,
};

// The saved local answer and the evidence that prepare() checks.
const answer = { trials: 10_000, stockouts: 623, totalShortfall: 9_774 };
const originalBytes = Buffer.from("{ \"seed\": 2026, \"stock\": 350, \"trials\": 10000 }\n");
const input = JSON.parse(originalBytes.toString());
const entrySha256 = "a".repeat(64), manifestSha256 = "b".repeat(64), sourceSha256 = "c".repeat(64);
const sample = {
  originalBytes, savedResult: answer,
  comparison: { name: target.name, inputSha256: hash("sha256", originalBytes),
    resultSha256: hash("sha256", JSON.stringify(answer)), entrySha256, manifestSha256, sourceSha256 },
  preview: { schemaVersion: 1, backend: "local-process", name: target.name, mode: "offline",
    operation: "deploy", status: "preview", entry: "jobs/measure.ts", digest: target.digest,
    timeoutSeconds: 30, maxAttempts: 1, files: [
      { file: "jobs/measure.ts", digest: entrySha256 },
      { file: "jobs/measure.json", digest: manifestSha256 },
      { file: "jobs/calculation.ts", digest: sourceSha256 },
    ] },
};

// The fixture omits content expiry and uses an unexpired synthetic identity.
const runId = "run_" + "5".repeat(32);
const receipt = { id: runId, job: target.name, versionId: target.versionId, status: "queued",
  statusUrl: "/v1/runs/" + runId, createdAt: "2026-01-01T00:00:00Z" };
const attempt = { id: "attempt-1", status: "succeeded", launched: true, exitCode: 0 };
const usage = { settledAt: "2026-01-01T00:00:16Z", reservedSeconds: 90, settlementCount: 1 };
const settled = { ...receipt, status: "succeeded", lineage: null, error: null, costMicroUsd: 6000,
  output: { totalShortfall: 9_774, trials: 10_000, stockouts: 623 }, // Key order may differ.
  finishedAt: "2026-01-01T00:00:15Z", usage, attempts: [attempt], artifacts: [] };
const unsettled = { ...settled, usage: { ...usage, settledAt: null } };
const evidence = { runId, backend: "aws", status: "succeeded", attemptCount: 1, costMicroUsd: 6000,
  attempts: [attempt], artifacts: [], usage };
const fullRead = ["GET /me", "GET /runs/" + runId, "GET /runs/" + runId + "/evidence"];

const where = "workspace_id=$1 AND project_id=$2 AND owner_id=$3 AND request_id=$4";
type Row = { keys: string[]; body: string; answer: string };

async function setup(t: TestContext) {
  const state: { run: unknown; revokeAfterRead: boolean } = { run: settled, revokeAfterRead: false };
  const calls: string[] = [], statements: string[] = [];

  // Intercept before any SDK work. Unknown requests throw and never reach a socket.
  t.mock.method(globalThis, "fetch", async (url: string | URL | Request, init?: RequestInit) => {
    const request = new Request(url, init);
    const call = request.method + " " + request.url.replace(base, "");
    calls.push(call);
    assert.ok(request.url.startsWith(base + "/"));
    const checking = request.headers.get("authorization") === "Bearer fixture-read";
    if (!checking) assert.equal(request.headers.get("authorization"), "Bearer " + apiKey);
    if (checking) assert.equal(request.method, "GET");
    assert.equal(request.redirect, "error");
    switch (call) {
      case "GET /me": return Response.json({ workspaceId: target.workspaceId, projectId: target.projectId,
        backend: "aws", environment: "development", scopes: checking ? ["read"] : ["read", "run"], expiresAt: null });
      case "POST /estimates": return Response.json({ reservedSeconds: 90, maxCreditMicroUsd: 9000 });
      case "GET /usage": return Response.json({ availableSeconds: 90, remainingProjectSeconds: 90, currency: "USD" });
      case "GET /jobs": return Response.json({ items: [{ name: target.name, activeVersionId: target.versionId,
        versions: [{ name: target.name, id: target.versionId, active: true, digest: target.digest,
          timeoutSeconds: 30, maxAttempts: 1 }] }] });
      case "POST /jobs/measure/runs":
        assert.deepEqual(await request.json(), { input });
        return Response.json(receipt, { status: 202 });
      case "GET /runs/" + runId: return Response.json(state.run);
      case "GET /runs/" + runId + "/evidence": return Response.json(evidence);
      default: throw Error("Unexpected request: " + call);
    }
  });

  // One in-memory row with the insert, compare-and-swap and scoped reads the route uses.
  const db: { row: Row | null } = { row: null };
  const query: Query = async (sql, values) => {
    statements.push(sql);
    const keys = values.slice(0, 4);
    const [text = "", last = ""] = values.slice(4);
    if (sql.startsWith("INSERT INTO forecast_trials ")) {
      if (db.row) throw Error("This fixture holds one row");
      db.row = { keys, body: text, answer: last };
      return { rows: [{ request_id: requestId }] };
    }
    const row = db.row && isDeepStrictEqual(db.row.keys, keys) ? db.row : null;
    switch (sql) {
      case "SELECT body FROM forecast_trials WHERE " + where:
        return { rows: row ? [{ body: row.body }] : [] };
      case "SELECT body, answer FROM forecast_trials WHERE " + where:
        return { rows: row ? [{ body: row.body, answer: row.answer }] : [] };
      case "UPDATE forecast_trials SET body=$5 WHERE " + where + " AND body=$6 RETURNING request_id":
        if (row?.body !== last) return { rows: [] };
        row.body = text;
        return { rows: [{ request_id: requestId }] };
      default: throw Error("Unexpected SQL: " + sql);
    }
  };

  const trial = forecastTrial(query, owner, requestId, target);
  const { reviewSha256 } = await trial.prepare(sample);
  assert.deepEqual(await trial.submit(apiKey, reviewSha256, originalBytes), { status: "accepted", runId });
  const saved = structuredClone(db.row);

  const authorize = async (request: Request, id: string) => {
    const revoked = state.revokeAfterRead && calls.at(-1) === fullRead.at(-1);
    const allowed = request.headers.get("authorization") === "Bearer fixture-session" && id === requestId;
    return allowed && !revoked ? { owner, target, readKey: "fixture-read" } : null;
  };
  const app = new Hono().route("/forecasts", hostedForecastRoutes(query, authorize));

  // Every Hono request must be read-only, both upstream and in storage.
  async function get() {
    calls.length = statements.length = 0;
    const response = await app.request("/forecasts/" + requestId,
      { headers: { authorization: "Bearer fixture-session" } });
    assert.ok(calls.every(call => call.startsWith("GET ")), calls.join(", "));
    assert.deepEqual(statements.map(sql => sql.split(" ")[0]), ["SELECT"]);
    assert.deepEqual(db.row, saved);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    return { code: response.status, body: await response.json() };
  }
  return { state, calls, get };
}

test("one request goes from 202 pending to 200 matched", async t => {
  const { state, calls, get } = await setup(t);
  state.run = unsettled;
  assert.deepEqual(await get(), { code: 202, body: { status: "pending" } });
  state.run = settled;
  assert.deepEqual(await get(), { code: 200, body: { status: "matched", result: answer } });
  assert.deepEqual(calls, fullRead);
});

test("an owner revoked after the read cannot see the answer", async t => {
  const { state, calls, get } = await setup(t);
  assert.equal((await get()).code, 200); // The same run is visible before revocation.
  state.revokeAfterRead = true;
  assert.deepEqual(await get(), { code: 404, body: { status: "missing" } });
  assert.deepEqual(calls, fullRead); // Revocation came after the complete read.
});

test("a different hosted result returns 409 without the saved answer", async t => {
  const { state, calls, get } = await setup(t);
  state.run = { ...settled, output: { ...answer, stockouts: 624 } };
  assert.deepEqual(await get(), { code: 409, body: { status: "different" } });
  assert.deepEqual(calls, fullRead);
});
