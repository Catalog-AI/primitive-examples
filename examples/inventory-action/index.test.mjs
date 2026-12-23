import test from "node:test";
import assert from "node:assert/strict";
import { report } from "./index.mjs";

const id = "run_" + "a".repeat(32);
const version = "ver_" + "b".repeat(32);
const csv = "stock,trials,stockouts,total_shortfall\n300,100000,49415,1319085\n";
const digest = "1141a7182acad08bed39b618d16870c765cfc764646566bd74faa973498106d2";
const file = {
  id: "art_" + "c".repeat(32), name: "inventory.csv", contentType: "text/csv",
  size: 64, digest, expiresAt: "2099-01-01T00:00:00Z",
};
const receipt = { id, job: "inventory-report", versionId: version, status: "queued" };
const done = {
  ...receipt, status: "succeeded", finishedAt: "2026-12-01T00:00:00Z",
  output: { artifactId: file.id }, artifacts: [{ id: "audit" }, file],
};
const me = { workspaceId: "ws_" + "1".repeat(32), projectId: "prj_" + "2".repeat(32), environment: "development" };
const common = {
  REPORT_TARGET: [me.workspaceId, me.projectId, me.environment].join("/"),
  REPORT_VERSION: version, REPORT_KEY: "fixture-only",
};
const submit = {
  ...common, REPORT_MODE: "submit", REPORT_APPROVE: "true",
  GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REPOSITORY_ID: "42", GITHUB_RUN_ID: "90",
};
const read = { ...common, REPORT_MODE: "read", REPORT_RUN: id };
function fixture({ state = done, body = csv, scopes = ["read"], accept, active = version } = {}) {
  const calls = [];
  const request = async (url, init) => {
    const path = new URL(url).pathname;
    calls.push({ path, ...init });
    assert.equal(url, "https://primitivesystems.dev" + path);
    assert.equal(init.redirect, "error");
    assert(init.signal instanceof AbortSignal);
    if (path === "/v1/me") return Response.json({ ...me, scopes });
    if (path === "/v1/jobs") return Response.json({ items: [{
      name: receipt.job, activeVersionId: active,
      versions: [{ name: receipt.job, id: version, active: true, timeoutSeconds: 1800, maxAttempts: 2 }],
    }] });
    if (path === "/v1/jobs/inventory-report/runs") return accept();
    if (path === "/v1/runs/" + id) return Response.json(state);
    if (path === "/v1/artifacts/" + file.id + "/download") return new Response(body);
    assert.fail("Unexpected path");
  };
  return { calls, request };
}

test("the default preview makes no requests", async () => {
  const { calls, request } = fixture();
  assert.deepEqual(await report({}, request), {
    "run-id": "", status: "preview", verified: "false", sha256: digest,
  });
  await assert.rejects(report({ REPORT_STOCK: "10001" }, request));
  assert.equal(calls.length, 0);
});

test("guard the event, consent, target, scope and active version before submitting", async () => {
  for (const override of [{ REPORT_KEY: "" }, { REPORT_APPROVE: "false" },
    { GITHUB_EVENT_NAME: "pull_request" }, { REPORT_RUN: id }, { REPORT_TARGET: "wrong" }]) {
    const { calls, request } = fixture();
    await assert.rejects(report({ ...submit, ...override }, request));
    assert.equal(calls.length, 0);
  }
  for (const config of [{ scopes: ["read"] }, { scopes: ["read", "run", "admin"] },
    { scopes: ["read", "run"], active: "other" }]) {
    const { calls, request } = fixture(config);
    await assert.rejects(report(submit, request));
    assert(calls.every(call => call.method === "GET"));
  }
});

test("a lost reply stops after one POST and rerunning preserves the key and input", async () => {
  let dropped = true;
  const { calls, request } = fixture({ scopes: ["read", "run"], accept() {
    if (dropped) throw new Error("private response text");
    return Response.json(receipt, { status: 202 });
  } });
  await assert.rejects(report(submit, request), { message: "Submission unconfirmed. Reconcile before retrying." });
  const posts = () => calls.filter(call => call.method === "POST");
  assert.equal(posts().length, 1);
  dropped = false;
  const result = await report({ ...submit, GITHUB_RUN_ATTEMPT: "2" }, request);
  assert.deepEqual(result, { "run-id": id, status: "queued", verified: "false", sha256: digest });
  assert.equal(posts().length, 2);
  for (const post of posts()) {
    assert.equal(post.headers["Idempotency-Key"], "gha:42:90:inventory-report");
    assert.deepEqual(JSON.parse(post.body), { input: { seed: 41, stock: 300, trials: 100000 } });
  }
});

test("stop on an unconfirmed receipt or a rate limit without another POST", async () => {
  for (const accept of [
    () => Response.json({ ...receipt, id: "untrusted" }, { status: 202 }),
    () => new Response("private response text", { status: 429 }),
  ]) {
    const { calls, request } = fixture({ scopes: ["read", "run"], accept });
    await assert.rejects(report(submit, request), e => !e.message.includes("private response text"));
    assert.equal(calls.filter(c => c.method === "POST").length, 1);
  }
});

test("receipt mismatch retains the accepted ID for reconciliation", async () => {
  const { request } = fixture({ scopes: ["read", "run"],
    accept: () => Response.json({ ...receipt, versionId: "other" }, { status: 202 }) });
  const result = await report(submit, request);
  assert.equal(result["run-id"], id);
  assert.equal(result.status, "unexpected-receipt");
  assert.equal(result.verified, "false");
});

test("each read checks once and only a verified download passes", async () => {
  const waiting = fixture({ state: { ...receipt, status: "retry_wait" } });
  assert.equal((await report(read, waiting.request)).verified, "false");
  assert.deepEqual(waiting.calls.map(c => c.path), ["/v1/me", "/v1/runs/" + id]);
  const completed = fixture();
  assert.equal((await report(read, completed.request)).verified, "true");
  assert.equal(completed.calls.length, 3);
  assert(completed.calls.every(c => c.method === "GET"));
});

test("reject untrusted or expired results and keep read mode read-only", async () => {
  for (const config of [
    { scopes: ["read", "run"] }, { state: { ...done, versionId: "other" } },
    { state: { ...done, status: "failed" } }, { state: { ...done, finishedAt: null } },
    { state: { ...done, artifacts: [file, file] } },
    { state: { ...done, artifacts: [{ ...file, expiresAt: "2000-01-01T00:00:00Z" }] } },
    { body: csv + "x" }, { body: csv.replace("300", "301") },
  ]) {
    const { calls, request } = fixture(config);
    await assert.rejects(report(read, request));
    assert(calls.length <= 3 && calls.every(c => c.method === "GET"));
  }
});
