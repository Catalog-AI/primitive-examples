// Test-only transport for the real SDK. No network fallback.
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import spec from "./src/latency.json" with { type: "json" };

const { JOBS_PROJECT_ID: projectId, JOBS_WORKSPACE_ID: workspaceId, SCENARIO: scenario } = process.env;
const dir = process.argv[3];
const service = process.env.FIXTURE_SERVICE;
const accepted = join(service, "accepted.json");
const read = file => JSON.parse(readFileSync(join(dir, file)));
const { digest, versionId } = JSON.parse(readFileSync(join(service, "activation.json")));
const other = "ver_" + "9".repeat(32);
const id = "run_" + "5".repeat(32);
const createdAt = new Date().toISOString();
const expired = "2026-01-01T00:00:00Z";
const receipt = { id, job: "latency", versionId, createdAt, statusUrl: "/v1/runs/" + id, status: "queued" };
const json = (data, status = 200) => Response.json(data, { status });

globalThis.fetch = async (url, { method, headers, body, redirect }) => {
  const { origin, pathname, search } = new URL(url);
  const route = method + " " + pathname;
  appendFileSync(join(service, "calls"), route + "\n");
  assert.equal(origin, "https://primitivesystems.dev");
  assert.equal(search, "");
  assert.equal(redirect, "error");
  assert.equal(headers.authorization, "Bearer fixture");
  if (route === "GET /v1/me") return json({
    projectId, workspaceId: scenario === "wrong-scope" ? "ws_" + "8".repeat(32) : workspaceId,
    environment: "development", backend: scenario === "local" ? "local" : "aws",
    scopes: scenario === "read-only" ? ["read"] : ["read", "run"],
    expiresAt: scenario === "old-key" ? expired : scenario === "invalid-key" ? "2099-02-30T00:00:00Z" : null,
  });
  if (route === "POST /v1/estimates") {
    assert.deepEqual(JSON.parse(body), { timeoutSeconds: 30, maxAttempts: 2 });
    return json({
      reservedSeconds: 180, microUsdPerSecond: 100, minimumCreditMicroUsd: 6000,
      maxCreditMicroUsd: scenario === "price" ? 19000 : 18000, costMicroUsd: 18000,
      incrementalMicroUsd: scenario === "incremental" ? 1 : 0,
    });
  }
  if (route === "GET /v1/jobs") {
    if (scenario === "claimed") mkdirSync(join(dir, "run"), { mode: 0o700 });
    const active = scenario !== "changed";
    const version = { ...spec, id: versionId, digest, active, createdAt };
    if (scenario === "wrong-code") version.digest = "f".repeat(64);
    if (scenario === "wrong-schema") version.inputSchema = {};
    return json({ items: [{ name: "latency", activeVersionId: active ? versionId : other, versions: [version] }] });
  }
  if (route === "POST /v1/jobs/latency/runs") {
    const saved = read("run/request.json");
    assert.equal(headers["idempotency-key"], saved.idempotencyKey);
    assert.equal(body, JSON.stringify({ input: saved.plan.input }));
    // Keep the simulated acceptance outside the caller's records, even when the reply is lost.
    const actual = scenario === "race" ? { ...receipt, versionId: other } : receipt;
    writeFileSync(accepted, JSON.stringify(actual), { flag: "wx", mode: 0o600 });
    if (scenario === "lost") throw Error("Lost reply");
    if (scenario === "bad-url") return json({ ...receipt, statusUrl: "/v1/runs/other" }, 202);
    return json(actual, 202);
  }
  if (route === "GET " + receipt.statusUrl) return json({
    ...JSON.parse(readFileSync(accepted)), id: scenario === "other" ? "run_" + "6".repeat(32) : id,
    status: scenario === "running" ? "running" : scenario === "failed" ? "failed" : "succeeded", error: null,
    lineage: null, startedAt: createdAt, finishedAt: scenario === "running" ? null : createdAt,
    progress: 100, message: null, queueMs: 0, executionMs: 0, attempts: [], artifacts: [], events: [],
    contentExpiresAt: scenario === "expired" ? "2026-01-02T00:00:00Z" : "2099-01-01T00:00:00Z",
    costMicroUsd: scenario === "over" ? 20000 : 6000,
    usage: {
      reservedSeconds: 180, priceRevision: "usage-usd-1",
      usedSeconds: 60, releasedSeconds: 120, settlementCount: 1,
      settledAt: scenario === "unsettled" ? null : createdAt,
    },
    output: scenario === "gone" ? null : {
      overBudget: 2, requests: 20, region: "São Paulo", p95Ms: scenario === "wrong" ? 261 : 260,
    },
  });
  throw Error("Unexpected SDK request");
};
