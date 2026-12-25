// Node 24, SDK 0.2.3, synthetic transport only. No service or credentials.
import assert from "node:assert/strict";
import { hash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { stagedRun } from "./hosted.mjs";

const target = {
  workspaceId: "ws_" + "1".repeat(32), projectId: "prj_" + "2".repeat(32),
  versionId: "ver_" + "3".repeat(32), name: "measure", digest: "4".repeat(64), maxCreditMicroUsd: 9000,
};
const originalBytes = readFileSync(new URL("../own-function/sample.json", import.meta.url));
const changed = Buffer.concat([originalBytes, Buffer.from("\n")]);

// Use the real local worker and stage. Only the preview and service are fixtures.
function stage({ timeoutSeconds = 30, invoice = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), "local-report-"));
  try {
    const cli = join(import.meta.dirname, "../first-worker.mjs");
    let cwd = root, input = originalBytes;
    const run = (...args) => execFileSync(process.execPath, args, { cwd, input, env: {}, timeout: 15000 });
    if (invoice) {
      run(cli, "--init", "--example");
      cwd = join(root, "invoice-worker");
      input = readFileSync(join(cwd, "sample.json"));
    } else {
      copyFileSync(new URL("../own-function/src/report.ts", import.meta.url), join(cwd, "report.ts"));
      run(cli, "--init", "--from", "./report.ts#buildReport");
    }
    const worker = "first-job/worker.mjs";
    run(worker, "request", "sample-1");
    run(worker, "work-next", "--id", "sample-1");
    const savedResult = JSON.parse(run(worker, "result", "sample-1"));
    const flags = timeoutSeconds === 30 ? [] : ["--timeout-seconds", String(timeoutSeconds)];
    run(join(import.meta.dirname, "stage.mjs"), "sample-1", target.name, "trial", ...flags);
    run(join(import.meta.dirname, "replay.mjs"), "trial", ...flags);
    const manifest = JSON.parse(readFileSync(join(cwd, "trial/jobs/measure.json")));
    assert.equal(manifest.timeoutSeconds, timeoutSeconds);
    assert.equal(manifest.maxAttempts, 1);
    const comparison = JSON.parse(readFileSync(join(cwd, "trial/comparison.json")));
    const files = ["jobs/measure.ts", "jobs/measure.json", "jobs/calculation.ts"].map(file => ({
      file, digest: hash("sha256", readFileSync(join(cwd, "trial", file))),
    }));
    const preview = { schemaVersion: 1, backend: "local-process", name: "measure",
      mode: "offline", operation: "deploy", status: "preview",
      entry: "jobs/measure.ts", digest: target.digest, timeoutSeconds, maxAttempts: 1, files };
    return { preview, comparison, originalBytes: input, savedResult };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
const sample = stage();
const { preview, savedResult } = sample;
const reordered = { p95Ms: 260, requests: 20, region: "São Paulo", overBudget: 2 };

// One committed SQL statement per call. A new connection must see each write.
function ledger(path) {
  function query(sql, ...args) {
    const db = new DatabaseSync(path);
    try { return db.prepare(sql).get(...args); } finally { db.close(); }
  }
  query("CREATE TABLE IF NOT EXISTS requests (owner TEXT, id TEXT, body TEXT NOT NULL, PRIMARY KEY(owner,id)) STRICT");
  return {
    get: (owner, id) => query("SELECT body FROM requests WHERE owner=? AND id=?", owner, id)?.body ?? null,
    swap: (owner, id, before, after) => !!(before === null
      ? query("INSERT INTO requests VALUES (?,?,?) ON CONFLICT DO NOTHING RETURNING id", owner, id, after)
      : query("UPDATE requests SET body=? WHERE owner=? AND id=? AND body=? RETURNING id", after, owner, id, before)),
  };
}

function fixture(t, config = target) {
  const { timeoutSeconds = 30 } = config;
  const reservedSeconds = timeoutSeconds + 60;
  const root = mkdtempSync(join(tmpdir(), "staged-run-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = ledger(join(root, "app.sqlite"));
  const app = (owner = "shop") => stagedRun(store, owner, "batch-7", config);
  const current = () => JSON.parse(store.get("shop", "batch-7"));
  const id = "run_" + "5".repeat(32);
  const receipt = { id, job: "measure", versionId: target.versionId, status: "queued",
    statusUrl: "/v1/runs/" + id, createdAt: "2026-01-01T00:00:00Z" };
  const attempt = { id: "attempt-1", status: "succeeded", launched: true, exitCode: 0 };
  const usage = { settledAt: "2026-01-01T00:00:16Z", reservedSeconds, settlementCount: 1 };
  const api = {
    me: { workspaceId: target.workspaceId, projectId: target.projectId, backend: "aws",
      environment: "development", scopes: ["read", "run"], expiresAt: null },
    quote: { reservedSeconds, maxCreditMicroUsd: reservedSeconds * 100 },
    usage: { availableSeconds: reservedSeconds, remainingProjectSeconds: reservedSeconds, currency: "USD" },
    version: { name: "measure", id: target.versionId, active: true, digest: target.digest,
      timeoutSeconds, maxAttempts: 1 },
    receipt: { ...receipt },
    detail: { ...receipt, status: "succeeded", lineage: null, error: null, costMicroUsd: 6000, output: { ...reordered },
      finishedAt: "2026-01-01T00:00:15Z", usage, attempts: [attempt], artifacts: [] },
    evidence: { runId: id, backend: "aws", status: "succeeded", attemptCount: 1, costMicroUsd: 6000,
      attempts: [{ ...attempt }], artifacts: [], usage: { ...usage } },
  };
  const calls = [], posts = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const request = new Request(url, init);
    const path = request.method + " " + request.url.slice("https://primitivesystems.dev/v1".length);
    calls.push(path);
    assert.equal(request.redirect, "error");
    assert.equal(request.headers.get("authorization"), "Bearer fixture");
    assert.ok(request.url.startsWith("https://primitivesystems.dev/v1/"));
    if (path === "GET /me") return Response.json(api.me);
    if (path === "POST /estimates") {
      assert.deepEqual(await request.json(), { timeoutSeconds, maxAttempts: 1 });
      return Response.json(api.quote);
    }
    if (path === "GET /usage") return Response.json(api.usage);
    if (path === "GET /jobs") return Response.json({ items: [
      { name: "measure", activeVersionId: target.versionId, versions: [api.version] },
    ] });
    if (path === "POST /jobs/measure/runs") {
      const saved = current();
      posts.push({ state: saved.status, key: request.headers.get("idempotency-key"), body: await request.json() });
      if (api.lose) throw Error("lost reply");
      return Response.json(api.receipt, { status: 202 });
    }
    if (path === "GET /runs/" + id) return Response.json(api.detail);
    if (path === "GET /runs/" + id + "/evidence") return Response.json(api.evidence);
    throw Error("Unexpected request");
  });
  return { app, current, api, calls, posts, id, store };
}

test("review the original invoice bytes and send the staged items envelope once", async t => {
  const { app, api, calls, current, id, posts, store } = fixture(t);
  const invoice = stage({ invoice: true });
  const { originalBytes, comparison, savedResult } = invoice;
  const items = [50, 75, 125];
  assert.deepEqual(JSON.parse(originalBytes), items);
  assert.deepEqual(savedResult, { count: 3, total: 250 });
  assert.equal(comparison.inputEnvelope, "items");
  const { inputEnvelope, ...unmarked } = comparison;
  await assert.rejects(app().prepare({ ...invoice, comparison: unmarked }));
  await assert.rejects(app().prepare({ ...invoice, comparison: { ...comparison, inputEnvelope: "rows" } }));
  assert.equal(current(), null);

  const review = await app().prepare(invoice);
  const saved = current();
  assert.equal(review.inputSha256, hash("sha256", originalBytes));
  assert.equal(review.inputEnvelope, inputEnvelope);
  assert.equal(saved.plan.inputEnvelope, inputEnvelope);
  const submit = bytes => app().submit("fixture", review.reviewSha256, bytes);
  assert.deepEqual(await submit(Buffer.concat([originalBytes, Buffer.from("\n")])), { status: "blocked" });
  assert.deepEqual(await submit(Buffer.from(JSON.stringify({ items }))), { status: "blocked" });

  // Even a self-consistent prior approval needs the correct array mapping.
  const replace = (a, b) => store.swap("shop", "batch-7", JSON.stringify(a), JSON.stringify(b));
  for (const marker of [undefined, "rows"]) {
    const prior = current();
    prior.plan.inputEnvelope = marker;
    prior.reviewSha256 = hash("sha256", JSON.stringify(prior.plan));
    assert.notEqual(prior.reviewSha256, review.reviewSha256);
    assert.ok(replace(saved, prior));
    assert.deepEqual(await app().submit("fixture", prior.reviewSha256, originalBytes), { status: "blocked" });
    assert.ok(replace(prior, saved));
  }
  assert.deepEqual(calls, []);

  assert.deepEqual(await submit(originalBytes), { status: "accepted", runId: id });
  assert.deepEqual(await submit(originalBytes), { status: "check" });
  assert.deepEqual(posts, [{ state: "unknown", key: saved.plan.key, body: { input: { items } } }]);
  api.detail.output = savedResult;
  assert.deepEqual(await app().check("fixture", savedResult), { status: "matched" });
});

test("an object with its own items field keeps the original review format", async t => {
  const { app, current, calls, posts, id } = fixture(t);
  const input = { items: [50, 75, 125], tax: 20 };
  const bytes = Buffer.from(JSON.stringify(input));
  const comparison = { ...sample.comparison, inputSha256: hash("sha256", bytes) };
  const record = { ...sample, originalBytes: bytes, comparison };
  for (const inputEnvelope of ["items", "rows", null]) {
    await assert.rejects(app().prepare({ ...record, comparison: { ...comparison, inputEnvelope } }));
  }
  const review = await app().prepare(record);
  assert.ok(!Object.hasOwn(review, "inputEnvelope"));
  const { owner, id: requestId, scope, key, inputSha256, resultSha256 } = current().plan;
  const legacy = { owner, id: requestId, scope, key, inputSha256, resultSha256 };
  assert.deepEqual(current().plan, legacy);
  const approval = hash("sha256", JSON.stringify(legacy));
  assert.equal(review.reviewSha256, approval);
  assert.deepEqual(calls, []);
  assert.deepEqual(await app().submit("fixture", approval, bytes), { status: "accepted", runId: id });
  assert.deepEqual(posts, [{ state: "unknown", key, body: { input } }]);
});

test("the items envelope counts toward the compact request limit", async t => {
  const { app, current, calls } = fixture(t);
  const prepare = size => {
    const text = "x".repeat(100);
    const items = Array.from({ length: 1000 }, () => ({ a: text, b: text, c: "x" }));
    let remaining = size - Buffer.byteLength(JSON.stringify({ input: { items } }));
    for (const row of items) {
      const extra = Math.min(99, remaining);
      row.c += text.slice(0, extra);
      remaining -= extra;
    }
    assert.equal(remaining, 0);
    const bytes = Buffer.from(JSON.stringify(items));
    const comparison = { ...sample.comparison, inputSha256: hash("sha256", bytes), inputEnvelope: "items" };
    return app().prepare({ ...sample, comparison, originalBytes: bytes });
  };
  await assert.rejects(prepare(262145), /256 KiB/);
  assert.equal(current(), null);
  await prepare(262144);
  assert.deepEqual(calls, []);
});

test("reject invalid timeouts and reopen a default review with an explicit 30 seconds", async t => {
  const { app, store, calls } = fixture(t);
  const reopen = timeoutSeconds => stagedRun(store, "shop", "batch-7", { ...target, timeoutSeconds });
  for (const value of [null, "60", true, 29, 30.5, 3601, NaN, Infinity]) assert.throws(() => reopen(value));
  const review = await app().prepare(sample);
  assert.equal(review.reservedSeconds, 90);
  assert.deepEqual(await reopen(30).check("fixture", savedResult), { status: "prepared" });
  assert.deepEqual(calls, []);
});

test("a longer run needs matching offline settings, approval, live reservation and version", async t => {
  const config = { ...target, timeoutSeconds: 3600, maxCreditMicroUsd: 366000 };
  const { app, store, calls, current, api, posts, id } = fixture(t, config);
  const long = stage({ timeoutSeconds: 3600 });
  const plan = { ...long.preview, priceRevision: "usage-usd-1", reservedSeconds: 3660,
    maxCreditMicroUsd: 366000, maxIncrementalMicroUsd: 0 };
  const reviewed = { ...long, preview: plan };
  const reopen = changes => stagedRun(store, "shop", "batch-7", { ...config, ...changes });
  await assert.rejects(app().prepare(long)); // No estimate.
  await assert.rejects(reopen({ timeoutSeconds: undefined }).prepare(reviewed));
  await assert.rejects(reopen({ maxCreditMicroUsd: 365999 }).prepare(reviewed));
  for (const change of [{ timeoutSeconds: 30 }, { maxAttempts: 2 }, { priceRevision: "other" },
    { reservedSeconds: 90 }, { maxCreditMicroUsd: 365999 }, { maxIncrementalMicroUsd: 1 }]) {
    await assert.rejects(app().prepare({ ...long, preview: { ...plan, ...change } }));
  }
  assert.equal(current(), null);
  const review = await app().prepare(reviewed);
  assert.equal(review.timeoutSeconds, 3600);
  assert.equal(review.maxAttempts, 1);
  assert.equal(review.reservedSeconds, 3660);
  const submit = trial => trial.submit("fixture", review.reviewSha256, originalBytes);
  assert.deepEqual(await submit(reopen({ timeoutSeconds: 3599 })), { status: "blocked" });
  assert.deepEqual(await submit(reopen({ maxCreditMicroUsd: 366001 })), { status: "blocked" });
  assert.deepEqual(calls, []);
  for (const [record, field, value] of [
    [api.quote, "reservedSeconds", 90], [api.quote, "maxCreditMicroUsd", 366001],
    [api.usage, "availableSeconds", 3659], [api.version, "timeoutSeconds", 30], [api.version, "maxAttempts", 2],
  ]) {
    const saved = record[field];
    record[field] = value;
    assert.deepEqual(await submit(app()), { status: "blocked" });
    record[field] = saved;
  }
  assert.equal(posts.length, 0);
  assert.deepEqual(await submit(app()), { status: "accepted", runId: id });
  assert.equal(posts.length, 1);
  assert.deepEqual(await app().check("fixture", long.savedResult), { status: "matched" });
  api.detail.usage.reservedSeconds = api.evidence.usage.reservedSeconds = 90;
  assert.deepEqual(await app().check("fixture", long.savedResult), { status: "unverified" });
});

test("check inline result size and file references before saving or sending", async t => {
  const { app, current, calls } = fixture(t);
  const trial = app();
  function withResult(value) {
    const resultSha256 = hash("sha256", JSON.stringify(value));
    return { ...sample, savedResult: value, comparison: { ...sample.comparison, resultSha256 } };
  }
  const exact = "é".repeat(32767); // Two bytes each, plus two JSON quotes.
  await assert.rejects(trial.prepare(withResult(exact + "a")), /64 KiB/);
  await assert.rejects(trial.prepare(withResult({ artifactId: "build-124", bytes: 570 })), /file reference/);
  assert.equal(current(), null);
  await trial.prepare(withResult(exact));
  assert.equal(current().status, "prepared");
  assert.deepEqual(calls, []);
});

test("commit the claim before one POST, restart and check only its result", async t => {
  const { app, current, api, calls, posts, id } = fixture(t);
  const { reviewSha256 } = await app().prepare(sample);
  assert.equal(current().status, "prepared");
  assert.doesNotMatch(JSON.stringify(current()), /durationsMs|p95Ms|fixture|Paulo/);
  assert(!JSON.stringify(current()).includes(originalBytes.toString("base64")));
  assert.deepEqual(calls, []);
  const submit = () => app().submit("fixture", reviewSha256, originalBytes);
  const replies = await Promise.all([submit(), submit()]);
  assert.ok(replies.some(r => r.status === "accepted" && r.runId === id));
  assert.deepEqual(posts, [{ state: "unknown", key: current().plan.key, body: { input: JSON.parse(originalBytes) } }]);
  calls.length = 0;
  assert.deepEqual(await app("other").check("fixture", savedResult), { status: "unverified" });
  assert.deepEqual(calls, []);
  api.me.scopes = ["read"];
  api.version.active = false;
  assert.deepEqual(await app().check("fixture", savedResult), { status: "matched" });
  assert.deepEqual(calls, ["GET /me", "GET /runs/" + id, "GET /runs/" + id + "/evidence"]);
  api.detail.output.p95Ms++;
  assert.deepEqual(await app().check("fixture", savedResult), { status: "different" });
  api.evidence.attempts[0].exitCode = 1;
  assert.deepEqual(await app().check("fixture", savedResult), { status: "unverified" });
  assert.ok(calls.every(call => call.startsWith("GET ")));
});

test("a lost reply remains unresolved without another send", async t => {
  const { app, api, calls, posts } = fixture(t);
  const { reviewSha256 } = await app().prepare(sample);
  api.lose = true;
  assert.deepEqual(await app().submit("fixture", reviewSha256, originalBytes), { status: "unknown" });
  calls.length = 0;
  await assert.rejects(app().prepare(sample));
  assert.deepEqual(await app().submit("fixture", reviewSha256, originalBytes), { status: "check" });
  assert.deepEqual(await app().check("fixture", savedResult), { status: "unknown" });
  assert.deepEqual(calls, []);
  assert.equal(posts.length, 1);
});

test("a new request ID cannot reuse the approval for a lost reply", async t => {
  const { app, current, api, posts, store, calls } = fixture(t);
  const original = await app().prepare(sample);
  api.lose = true;
  assert.deepEqual(await app().submit("fixture", original.reviewSha256, originalBytes), { status: "unknown" });
  const saved = current();
  calls.length = 0;

  const next = stagedRun(store, "shop", "batch-8", target);
  const review = await next.prepare(sample);
  assert.notEqual(review.reviewSha256, original.reviewSha256);
  assert.notEqual(JSON.parse(store.get("shop", "batch-8")).plan.key, saved.plan.key);
  assert.deepEqual(await next.submit("fixture", original.reviewSha256, originalBytes), { status: "blocked" });
  assert.deepEqual(current(), saved);
  assert.deepEqual(calls, []);
  assert.equal(posts.length, 1);
});

test("require exact bytes, review, project, reservation and active bundle", async t => {
  const { app, api, calls, posts, current } = fixture(t);
  await assert.rejects(app().prepare({ ...sample, originalBytes: changed }));
  await assert.rejects(app().prepare({ ...sample, savedResult: { ...savedResult, p95Ms: 261 } }));
  await assert.rejects(app().prepare({ ...sample, preview: { ...preview, digest: "0".repeat(64) } }));
  const { reviewSha256 } = await app().prepare(sample);
  assert.deepEqual(await app().submit("fixture", "unapproved", originalBytes), { status: "blocked" });
  assert.deepEqual(await app().submit("fixture", reviewSha256, changed), { status: "blocked" });
  assert.deepEqual(calls, []);
  for (const [record, field, value] of [
    [api.me, "projectId", "other"], [api.me, "environment", "production"], [api.me, "scopes", ["read"]],
    [api.version, "active", false], [api.quote, "maxCreditMicroUsd", 9001],
    [api.usage, "remainingProjectSeconds", 89], [api.version, "digest", "other"],
  ]) {
    const saved = record[field];
    record[field] = value;
    assert.deepEqual(await app().submit("fixture", reviewSha256, originalBytes), { status: "blocked" });
    record[field] = saved;
  }
  assert.equal(posts.length, 0);
  api.receipt.versionId = "other";
  assert.deepEqual(await app().submit("fixture", reviewSha256, originalBytes), { status: "unknown" });
  assert.equal(current().reconcileId, api.receipt.id);
  assert.deepEqual(await app().check("fixture", savedResult), { status: "unknown" });
  assert.equal(posts.length, 1);
});

test("wrong or expired results never count as a match", async t => {
  const { app, api, calls } = fixture(t);
  const { reviewSha256 } = await app().prepare(sample);
  await app().submit("fixture", reviewSha256, originalBytes);
  calls.length = 0;
  assert.equal((await app().check("fixture", { ...reordered })).status, "unverified");
  assert.equal(calls.length, 0);
  const run = api.detail;
  for (const [change, status] of [
    [{ finishedAt: null, status: "running" }, "pending"],
    [{ status: "failed" }, "failed"],
    [{ usage: { ...run.usage, settledAt: null } }, "pending"],
    [{ versionId: "other" }, "unverified"], [{ lineage: "replay" }, "unverified"],
    [{ contentExpiresAt: "2000-01-01T00:00:00Z" }, "unverified"],
    [{ output: null }, "unverified"], [{ costMicroUsd: 9001 }, "unverified"],
  ]) {
    api.detail = { ...run, ...change };
    assert.equal((await app().check("fixture", savedResult)).status, status);
  }
  assert.ok(calls.every(call => call.startsWith("GET ")));
});

test("stop if the report expires while fetching platform evidence", async t => {
  const { app, api, calls, posts } = fixture(t);
  const { reviewSha256 } = await app().prepare(sample);
  const reply = await app().submit("fixture", reviewSha256, originalBytes);
  assert.equal(reply.status, "accepted");
  const deadline = Date.parse("2026-01-02T00:00:15Z");
  api.detail.contentExpiresAt = new Date(deadline).toISOString();
  calls.length = 0;
  t.mock.method(Date, "now", () => calls.at(-1)?.endsWith("/evidence") ? deadline : deadline - 1);
  assert.deepEqual(await app().check("fixture", savedResult), { status: "unverified" });
  assert.ok(calls.at(-1).endsWith("/evidence"));
  assert.equal(posts.length, 1);
});
