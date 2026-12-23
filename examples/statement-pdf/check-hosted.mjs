// Only this test exercises submission. The SDK sees an in-memory API at a reserved .invalid name.
import assert from "node:assert/strict";
import { hash } from "node:crypto";
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { Jobs } from "@primitivesystemsdev/sdk";
import { snapshot } from "./fixture.mjs";
import { hostedStatementResponse, limits, prepareStatement } from "./hosted.mjs";
import job, { render } from "./jobs/statements.ts";
import manifest from "./jobs/statements.json" with { type: "json" };
import { sqliteStatementLoader } from "./sqlite-loader.mjs";

// Independent reference from the approved fixture and its local PDF, not a provider response.
const approval = {
  origin: "https://statements.invalid", workspaceId: "ws_" + "a".repeat(32),
  projectId: "prj_" + "b".repeat(32), versionId: "ver_" + "c".repeat(32), revision: "r7",
  inputSha256: "2251a668ee8345e66246de1b67c3008072d3811599847c95aa19e11a8fa609fc",
  pdfSha256: "702f8905157d41031aa133a44583f2e14b3dab5a51cb1ec3d3c290f834cba913", bytes: 74921,
  bundleSha256: "1".repeat(64), ceilingMicroUsd: 36000,
};
const { workspaceId, projectId, versionId, revision, origin } = approval;
const senderMe = { workspaceId, projectId, environment: "development", scopes: ["read", "run"] };
const estimate = { reservedSeconds: 360, microUsdPerSecond: 100, maxCreditMicroUsd: 36000 };
const usage = { availableSeconds: 400, remainingProjectSeconds: 360, microUsdPerSecond: 100, currency: "USD" };
const target = {
  name: job.name, activeVersionId: approval.versionId,
  versions: [{ ...manifest, id: approval.versionId, digest: approval.bundleSha256, active: true }],
};

test("stop before preparing an unapproved input, version or hold", () => {
  assert.deepEqual(limits, { timeoutSeconds: 120, maxAttempts: 2 });
  const review = { origin, me: senderMe, target, usage, estimate };
  assert.throws(() => prepareStatement(approval, snapshot, { ...review, origin: "https://other.invalid" }), /project/);
  assert.throws(() => prepareStatement(approval, snapshot, { ...review, me: { ...senderMe, projectId: "other" } }), /project/);
  for (const delta of [{ reservedSeconds: 240, maxCreditMicroUsd: 24000 }, { maxCreditMicroUsd: undefined }]) {
    assert.throws(() => prepareStatement(approval, snapshot, { ...review, estimate: { ...estimate, ...delta } }), /hold/);
  }
  for (const delta of [{ availableSeconds: 359 }, { remainingProjectSeconds: 359 }, { microUsdPerSecond: 101 }]) {
    assert.throws(() => prepareStatement(approval, snapshot, { ...review, usage: { ...usage, ...delta } }), /hold/);
  }
  assert.throws(() => prepareStatement({ ...approval, ceilingMicroUsd: 35999 }, snapshot, review), /hold/);
  assert.throws(() => prepareStatement({ ...approval, bundleSha256: "2".repeat(64) }, snapshot, review), /version/);
  const stale = structuredClone(review);
  stale.target.versions[0].timeoutSeconds = 200;
  assert.throws(() => prepareStatement(approval, snapshot, stale), /version/);
  const changed = structuredClone(snapshot);
  changed.sites[0].picked++;
  assert.throws(() => prepareStatement(approval, changed, review), /approved/);
});

test("a saved submission survives reopening, a read never submits and the viewer still needs all 50 sites", async t => {
  const tmp = mkdtempDisposableSync(join(tmpdir(), "statements-"));
  const path = join(tmp.path, "app.sqlite");
  let db = new DatabaseSync(path);
  t.after(() => { db.close(); tmp.remove(); });
  const { account, month, sites } = snapshot;
  db.exec(`
    CREATE TABLE approved_statements(account,revision,month,page_count);
    CREATE TABLE statement_pages(account,revision,page,code,received,picked,returns);
    CREATE TABLE site_access(viewer,account,code);
    CREATE TABLE submissions(account,revision,approval,plan,receipt,PRIMARY KEY(account,revision));
  `);
  db.prepare("INSERT INTO approved_statements VALUES(?,?,?,?)").run(account, revision, month, sites.length);
  for (const [i, s] of sites.entries()) {
    db.prepare("INSERT INTO statement_pages VALUES(?,?,?,?,?,?,?)")
      .run(account, revision, i + 1, s.code, s.received, s.picked, s.returns);
    db.prepare("INSERT INTO site_access VALUES(?,?,?)").run("reader", account, s.code);
  }
  const loader = viewerId => sqliteStatementLoader(db, { viewerId, account, revision });
  const me = { workspaceId, projectId, environment: "development", scopes: ["read"] };
  const id = "run_" + "d".repeat(32);
  const receipt = {
    id, versionId, job: "statements", status: "queued",
    createdAt: new Date().toISOString(), statusUrl: "/v1/runs/" + id,
  };
  const run = { ...receipt };
  const file = { id: "art_" + "e".repeat(32), expiresAt: new Date(Date.now() + 60000).toISOString() };
  let pdf, revoke = false, sends = 0, downloads = 0, reads = 0;
  const row = () => db.prepare("SELECT * FROM submissions WHERE account=? AND revision=?").get(account, revision);
  const plan = () => JSON.parse(row().plan);
  t.mock.method(globalThis, "fetch", async (url, { method, body, headers }) => {
    if (method === "GET" && url === origin + "/v1/me" && headers.authorization === "Bearer synthetic-sender") {
      return Response.json(senderMe);
    }
    if (method === "GET" && url === origin + "/v1/jobs") return Response.json({ items: [target] });
    if (method === "GET" && url === origin + "/v1/usage") return Response.json(usage);
    if (method === "POST" && url === origin + "/v1/estimates") {
      assert.deepEqual(JSON.parse(body), limits);
      return Response.json(estimate);
    }
    if (method === "POST" && url === origin + "/v1/jobs/statements/runs") {
      assert.equal(headers.authorization, "Bearer synthetic-sender");
      assert.equal(headers["idempotency-key"], plan().params.idempotencyKey);
      assert.equal(body, JSON.stringify({ input: snapshot }));
      if (++sends === 1) throw Error("Lost the accepted response");
      return Response.json(receipt);
    }
    assert.equal(method, "GET");
    assert.equal(headers.authorization, "Bearer synthetic-reader");
    reads++;
    if (url === origin + "/v1/me") return Response.json(me);
    if (url === origin + "/v1/runs/" + receipt.id) return Response.json(run);
    assert.equal(url, origin + "/v1/artifacts/" + file.id + "/download");
    downloads++;
    if (revoke) db.prepare("DELETE FROM site_access WHERE code=?").run(sites[0].code);
    return new Response(pdf);
  });
  const client = (apiKey = "synthetic-reader") => new Jobs({ baseUrl: origin, apiKey, retries: 0, timeoutMs: 3000 });
  const sender = client("synthetic-sender");
  const review = async (sdk, approved) => prepareStatement(approved, await loader("reader")(), {
    origin: sdk.baseUrl, me: await sdk.me(),
    target: (await sdk.jobs.list()).items.find(j => j.name === job.name),
    estimate: await sdk.estimate(limits),
    usage: await sdk.usage(),
  });
  const request = await review(sender, approval);
  db.prepare("INSERT INTO submissions VALUES(?,?,?,?,NULL)")
    .run(account, revision, JSON.stringify(approval), JSON.stringify(request));
  await assert.rejects(sender.runs.create(request.name, request.params), e =>
    e.error.outcome === "unknown" && e.error.retryable === false);
  db.close();
  db = new DatabaseSync(path);
  const approved = JSON.parse(row().approval);
  const read = (viewer = "reader", scope = approved) => hostedStatementResponse(client(), scope,
    { idempotencyKey: plan().params.idempotencyKey, receipt: JSON.parse(row().receipt) }, loader(viewer));
  assert.equal((await read()).status, 409);
  assert.deepEqual([sends, reads], [1, 0]);

  // A separate approval allows a first execution. Recover only the stored request in this mock.
  const original = plan();
  const resumed = client("synthetic-sender");
  assert.deepEqual(await review(resumed, approved), original);
  const recovered = await resumed.runs.create(original.name, original.params);
  assert.equal(recovered.job, original.name);
  assert.equal(recovered.versionId, versionId);
  const saved = db.prepare("UPDATE submissions SET receipt=? WHERE account=? AND revision=? AND receipt IS NULL")
    .run(JSON.stringify(recovered), account, revision);
  assert.equal(saved.changes, 1);
  assert.equal((await read("someone-else")).status, 404);
  assert.equal((await read("reader", { ...approval, revision: "r8" })).status, 404);
  db.exec("UPDATE statement_pages SET picked = picked + 1 WHERE page = 1");
  assert.equal((await read()).status, 404);
  db.exec("UPDATE statement_pages SET picked = picked - 1 WHERE page = 1");
  assert.equal(reads, 0);
  assert.equal((await read()).status, 202);
  assert.equal(downloads, 0);

  const output = await job.run(job.input.parse(original.params.input), {
    signal: new AbortController().signal,
    artifacts: {
      async put(name, bytes, contentType) {
        pdf = bytes;
        Object.assign(file, { name, contentType, digest: hash("sha256", pdf), size: pdf.length });
        return { id: file.id };
      },
      async commit(id) { assert.equal(id, file.id); return { id: "commit-1", committed: true }; },
    },
  });
  const other = { ...file, id: "art_" + "f".repeat(32) };
  Object.assign(run, { status: "succeeded", finishedAt: new Date().toISOString(), output, artifacts: [other, file] });
  const reply = await read();
  assert.equal(reply.status, 200);
  assert.equal(reply.headers.get("cache-control"), "private, no-store");
  assert.equal(reply.headers.get("content-type"), "application/pdf");
  assert.equal(reply.headers.get("content-disposition"), 'attachment; filename="statements.pdf"');
  assert.deepEqual(new Uint8Array(await reply.arrayBuffer()), pdf);
  assert.equal(downloads, 1);

  for (const [obj, prop, bad, status] of [
    [me, "workspaceId", "other", 503], [me, "scopes", ["run", "read"], 503],
    [me, "projectId", "other", 503], [me, "environment", "production", 503],
    [run, "id", "other", 503], [run, "versionId", "other", 503], [run, "job", "other", 503],
    [run, "status", "failed", 409], [run, "status", "timed_out", 409], [run, "status", "cancelled", 409],
    [run, "artifacts", [file, file], 503], [output, "artifactId", "commit-1", 503], [output, "pages", 49, 503],
    [file, "expiresAt", new Date(0).toISOString(), 410], [file, "digest", "0".repeat(64), 503],
    [run, "contentExpiresAt", new Date(0).toISOString(), 410], [run, "finishedAt", "invalid", 503],
    [file, "contentType", "application/pdf", 503], [file, "name", "other.pdf", 503],
  ]) {
    const old = obj[prop];
    obj[prop] = bad;
    assert.equal((await read()).status, status, prop);
    obj[prop] = old;
  }
  // Same title and 50 pages, different quantities. Even an internally consistent file must fail.
  const correct = pdf;
  const different = structuredClone(snapshot);
  different.sites[0].picked++;
  pdf = await render(different, new AbortController().signal);
  Object.assign(file, { digest: hash("sha256", pdf), size: pdf.length });
  assert.notEqual(file.digest, approval.pdfSha256);
  assert.equal((await read()).status, 503);
  pdf = correct;
  Object.assign(file, { digest: approval.pdfSha256, size: pdf.length });
  assert.equal(downloads, 1);
  pdf[0] ^= 1;
  assert.equal((await read()).status, 503);
  pdf[0] ^= 1;
  revoke = true;
  const denied = await read();
  assert.equal(denied.status, 404);
  assert.equal((await denied.arrayBuffer()).byteLength, 0);
  assert.deepEqual([sends, downloads], [2, 3]);
});
