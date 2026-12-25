import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createReportReader } from "./report-reader.ts";
import { createInventoryHandler } from "./report.mjs";
import spec from "../../jobs/inventory-batch.json" with { type: "json" };

const owner = "ae9ca522-011d-422e-ad39-64410c679bac";
const id = "68805879-d305-4a44-ab54-eac5b63cf507";
const permit = "7b66ed09-6df5-40e0-bcad-a3265c20e163";
const next = "394f3911-544b-4fab-9716-fbfdea521c55";
const url = "https://app.invalid/inventory?id=" + id;
const original = { seed: 41, stock: 300, trials: 100000 };
const inputs = [original, { ...original, seed: 42 }];
// Recorded outputs from ../assemble-forecast.test.mjs.
const rows = [
  { index: 0, ...inputs[0], stockouts: 49415, totalShortfall: 1319085 },
  { index: 1, ...inputs[1], stockouts: 49423, totalShortfall: 1324626 },
];

// Model a single conditional UPDATE returning zero or one row. No Supabase SDK or database.
function table(row) {
  return { from(name) {
    assert.equal(name, "inventory_exports");
    const where = {};
    let changes, min;
    return {
      select() { return this; },
      update(values) { changes = values; return this; },
      is(key, value) { return this.eq(key, value); },
      eq(key, value) { where[key] = value; return this; },
      gt(key, value) { min = [key, value]; return this; },
      abortSignal(signal) { signal.throwIfAborted(); return this; },
      async maybeSingle() {
        assert.ok(where.owner_id && where.id && where.revoked === false);
        if (Object.entries(where).some(([k, v]) => row[k] !== v) || (min && row[min[0]] <= min[1])) {
          return { data: null, error: null };
        }
        if (changes) Object.assign(row, changes);
        return { data: structuredClone(row), error: null };
      },
    };
  } };
}

function fixture(approved = inputs) {
  const item = {
    id, owner_id: owner, inputs: structuredClone(approved), workspace_id: "ws_" + "1".repeat(32),
    project_id: "prj_" + "2".repeat(32), version_id: "ver_" + "3".repeat(32), bundle_sha256: "4".repeat(64),
    permit_id: permit, approved_until: new Date(Date.now() + 60000).toISOString(), ceiling_micro_usd: 36000,
    revoked: false, request_sha256: null, attempt_id: null, run_id: null,
  };
  const version = { ...spec, active: true, id: item.version_id, digest: item.bundle_sha256 };
  const run = { id: "run_" + "5".repeat(32), versionId: version.id, job: spec.name, status: "queued" };
  const service = { calls: 0, posts: [], runs: new Map(), available: 360 };
  const invoke = async (method, viewer = owner, handler = createInventoryHandler) => {
    const send = async (target, init) => {
      service.calls++;
      const { origin, pathname } = new URL(target);
      assert.equal(origin, "https://primitivesystems.dev");
      assert.equal(init.redirect, "error");
      assert.equal(init.headers.get("Authorization"), method === "POST" ? "Bearer fixture-submit" : "Bearer fixture-read");
      init.signal.throwIfAborted();
      if (pathname === "/v1/me") return Response.json({
        projectId: item.project_id, workspaceId: item.workspace_id, environment: "development",
        scopes: service.scopes ?? (method === "GET" ? ["read"] : ["read", "run"]),
      });
      if (method === "GET") {
        assert.equal(init.method, "GET");
        assert.equal(pathname, "/v1/runs/" + run.id);
        if (service.revoke) item.revoked = true;
        return Response.json(run);
      }
      if (pathname === "/v1/jobs") return Response.json({
        items: [{ name: spec.name, activeVersionId: version.id, versions: [version] }],
      });
      if (pathname === "/v1/estimates") {
        assert.equal(init.method, "POST");
        assert.deepEqual(JSON.parse(init.body), { timeoutSeconds: 120, maxAttempts: 2 });
        return Response.json({ reservedSeconds: 360, microUsdPerSecond: 100, maxCreditMicroUsd: 36000 });
      }
      if (pathname === "/v1/usage") return Response.json({
        availableSeconds: service.available, remainingProjectSeconds: 360, microUsdPerSecond: 100, currency: "USD",
      });
      assert.equal(pathname, "/v1/jobs/inventory-batch/runs");
      assert.equal(init.method, "POST");
      assert.equal(item.permit_id, null);
      assert.ok(item.attempt_id && item.request_sha256);
      assert.equal(init.body, JSON.stringify({ input: { inputs: approved } }));
      const key = init.headers.get("Idempotency-Key");
      assert.equal(key, "inventory-batch/" + id);
      service.posts.push([key, init.body]);
      service.runs.set(key, run);
      if (service.loseReply) throw Error("Accepted, then disconnected");
      return Response.json(run, { status: 202 });
    };
    const ctx = { authMode: "user", userClaims: { id: viewer }, supabaseAdmin: table(item) };
    const body = method === "POST" ? JSON.stringify({ owner, inputs: [], run_id: "ignored" }) : undefined;
    function withSupabase(options, serve) {
      assert.equal(options.auth, "user");
      return req => serve(req, ctx);
    }
    const route = handler(withSupabase, { send, readToken: "fixture-read", submitToken: "fixture-submit" });
    return route(new Request(url, { method, body, headers: { Authorization: "Bearer fixture-viewer" } }));
  };
  const finish = () => Object.assign(run, {
    status: "succeeded", finishedAt: new Date().toISOString(), output: { rows: structuredClone(rows) },
  });
  return { item, service, invoke, finish, run, version };
}

test("two invocations spend one approval and the saved run survives a fresh handler", async () => {
  const { item, invoke, service, finish } = fixture();
  item.inputs[0].internalLabel = "local-only"; // Must not reach the job.
  const replies = await Promise.all([invoke("POST"), invoke("POST")]);
  assert.ok(replies.some(r => r.status === 202) && replies.every(r => [202, 409].includes(r.status)));
  assert.equal(service.posts.length, 1);
  const fresh = (await import("./report.mjs?cold")).createInventoryHandler;
  assert.equal((await invoke("GET", owner, fresh)).status, 202);
  finish();
  const reply = await invoke("GET", owner, fresh);
  assert.equal(reply.status, 200);
  assert.equal(reply.headers.get("cache-control"), "private, no-store");
  assert.equal(reply.headers.get("content-disposition"), 'attachment; filename="inventory.csv"');
  assert.equal(await reply.text(), "position,stock,trials,stockouts,total_shortfall\n" +
    "0,300,100000,49415,1319085\n1,300,100000,49423,1324626\n");
  assert.equal((await invoke("POST")).status, 202);
  assert.equal(service.posts.length, 1);
});

test("no automatic resend after an unknown outcome, exact request on a separate approval", async () => {
  const { item, service, invoke } = fixture();
  service.loseReply = true;
  assert.equal((await invoke("POST")).status, 409);
  assert.equal(item.run_id, null);
  assert.equal((await invoke("POST")).status, 409);
  assert.equal((await invoke("GET")).status, 409);
  assert.equal(service.posts.length, 1);
  item.permit_id = next; // Trusted operator only, after checking whether a first execution is still allowed.
  item.inputs[0].stock++;
  assert.equal((await invoke("POST")).status, 503);
  item.inputs[0] = { trials: 100000, stock: 300, seed: 41 }; // jsonb may reorder object keys.
  service.loseReply = false;
  assert.equal((await invoke("POST")).status, 202);
  assert.equal(service.posts.length, 2);
  assert.deepEqual(service.posts[0], service.posts[1]);
  assert.equal(service.runs.size, 1);
});

test("only an approved owner in budget may submit", async () => {
  const { invoke, item, service, version } = fixture();
  assert.equal((await invoke("GET", null)).status, 401);
  assert.equal((await invoke("POST", next)).status, 404);
  assert.equal(service.calls, 0);
  item.approved_until = new Date(0).toISOString();
  assert.equal((await invoke("POST")).status, 409);
  item.approved_until = new Date(Date.now() + 60000).toISOString();
  for (const [obj, key, value] of [[item, "ceiling_micro_usd", 35999], [version, "active", false],
    [version, "digest", "changed"], [version, "inputSchema", {}], [service, "scopes", ["deploy", "read"]],
    [service, "available", 359], [item.inputs[0], "trials", 100001]]) {
    const before = obj[key];
    obj[key] = value;
    assert.equal((await invoke("POST")).status, 503, key);
    obj[key] = before;
  }
  assert.equal(service.posts.length, 0);
  assert.equal(item.permit_id, permit);
});

test("wrong result, missing positions and access revoked mid-read never release the CSV", async () => {
  const { invoke, service, run, finish } = fixture();
  assert.equal((await invoke("POST")).status, 202);
  finish();
  assert.equal((await invoke("GET", next)).status, 404);
  for (const [obj, key, value] of [[run, "versionId", "wrong"], [run, "job", "wrong"],
    [run.output, "rows", rows.slice(1)], [run.output, "rows", [rows[1], rows[0]]]]) {
    const before = obj[key];
    obj[key] = value;
    assert.equal((await invoke("GET")).status, 503, key);
    obj[key] = before;
  }
  run.status = "timed_out";
  assert.equal((await invoke("GET")).status, 409);
  run.status = "succeeded";
  run.contentExpiresAt = null;
  assert.equal((await invoke("GET")).status, 503);
  run.contentExpiresAt = new Date(Date.now() + 60_000).toISOString();
  assert.equal((await invoke("GET")).status, 200);
  run.contentExpiresAt = new Date(0).toISOString();
  assert.equal((await invoke("GET")).status, 410);
  delete run.contentExpiresAt;
  service.revoke = true;
  const reply = await invoke("GET");
  assert.equal(reply.status, 404);
  assert.equal(await reply.text(), "");
  assert.equal(service.posts.length, 1);
});

test("120 stores can share a seed, 121 or a missing position must stop", async () => {
  const stores = Array.from({ length: 120 }, () => original);
  const { invoke, run, finish } = fixture(stores);
  assert.equal((await invoke("POST")).status, 202);
  finish();
  run.output.rows = stores.map((_, index) => ({ ...rows[0], index }));
  const csv = await (await invoke("GET")).text();
  const lines = csv.trimEnd().split("\n");
  assert.equal(lines.length, 121);
  assert.equal(lines.at(-1), "119,300,100000,49415,1319085");
  run.output.rows[34] = run.output.rows[35];
  assert.equal((await invoke("GET")).status, 503);
  const extra = fixture([...stores, original]);
  assert.equal((await extra.invoke("POST")).status, 503);
  assert.equal(extra.service.calls, 0);
});

test("stage a standalone function without enabling submissions or replacing files", async t => {
  const root = mkdtempSync(join(tmpdir(), "inventory stage "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const script = fileURLToPath(new URL("./stage.mjs", import.meta.url));
  const stage = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8" });
  const index = name => readFileSync(join(root, name, "index.ts"), "utf8");

  assert.equal(stage("inventory", "--with-typo").status, 1);
  const result = stage("inventory");
  assert.equal(result.status, 0, result.stderr);
  const entry = index("inventory");
  assert.match(entry, /submitToken: undefined/);
  assert.doesNotMatch(entry, /INVENTORY_JOBS_SUBMIT/);
  assert.equal(stage("inventory", "--with-submit").status, 1);
  assert.equal(index("inventory"), entry);
  assert.equal(stage("approved", "--with-submit").status, 0);
  assert.match(index("approved"), /submitToken: Deno\.env\.get\("INVENTORY_JOBS_SUBMIT"\)/);

  const staged = pathToFileURL(join(root, "inventory/examples/edge-inventory/report.mjs"));
  const { createInventoryHandler: create } = await import(staged.href);
  const read = (auth, options) => create(auth, { ...options, submitToken: undefined });
  const { invoke, item, service, finish } = fixture();
  assert.equal((await invoke("POST", owner, read)).status, 503);
  assert.equal(service.calls, 0);
  assert.equal(item.permit_id, permit);
  await invoke("POST"); // The app loses the response after the run ID was saved.
  assert.equal((await invoke("GET", owner, read)).status, 202);
  finish();
  assert.equal((await invoke("GET", next, read)).status, 404);
  const csv = await invoke("GET", owner, read);
  assert.equal(csv.status, 200);
  assert.match(await csv.text(), /1,300,100000,49423,1324626/);
  assert.equal(service.posts.length, 1);
});

test("the report panel checks the original export after either lost reply", async () => {
  for (const lostBeforeSave of [false, true]) {
    const { invoke, service, finish } = fixture();
    service.loseReply = lostBeforeSave;
    await invoke("POST"); // No reply reaches the panel.
    const states = [];
    const panel = createReportReader((exportId, init) => {
      assert.equal(exportId, id);
      assert.equal(init.method, "GET");
      assert.equal(init.cache, "no-store");
      assert.equal(init.redirect, "error");
      return invoke(init.method);
    }, state => states.push(state));
    await panel.check(id);
    if (lostBeforeSave) {
      assert.deepEqual(states.map(s => s.kind), ["checking", "review"]);
    } else {
      finish();
      await panel.check(id);
      assert.deepEqual(states.map(s => s.kind), ["checking", "pending", "checking", "ready"]);
      assert.match(await states.at(-1).csv.text(), /1,300,100000,49423,1324626/);
      panel.reset();
      assert.deepEqual(states.at(-1), { kind: "idle" });
    }
    assert.equal(service.posts.length, 1);
  }
});

test("the panel discards late CSVs after a newer check or sign-out", async () => {
  for (const signOut of [false, true]) {
    const late = Promise.withResolvers();
    const reading = Promise.withResolvers();
    const states = [];
    const reply = new Response("private", { headers: { "content-type": "text/csv" } });
    // Model a transport that already returned headers and ignores cancellation.
    reply.blob = () => { reading.resolve(); return late.promise; };
    const panel = createReportReader(async exportId => {
      return exportId === id ? reply : new Response(null, { status: 404 });
    }, state => states.push(state));
    const earlier = panel.check(id);
    await reading.promise;
    if (signOut) panel.reset();
    else await panel.check(next);
    late.resolve(new Blob(["private"]));
    await earlier;
    assert.deepEqual(states.at(-1), { kind: signOut ? "idle" : "unavailable" });
    assert.ok(states.every(state => !("csv" in state)));
  }
});

test("the panel only offers a nonempty CSV and never turns an error into a retry", async () => {
  for (const [reply, kind] of [
    [new Response(null, { status: 401 }), "sign-in"],
    [new Response(null, { status: 410 }), "expired"],
    [new Response(null, { status: 503 }), "unconfirmed"],
    [new Response("login", { headers: { "content-type": "text/html" } }), "unconfirmed"],
    [new Response("", { headers: { "content-type": "text/csv" } }), "unconfirmed"],
    [null, "unconfirmed"],
  ]) {
    let count = 0;
    const states = [];
    const panel = createReportReader(async () => {
      count++;
      if (!reply) throw Error("Disconnected");
      return reply;
    }, state => states.push(state));
    await panel.check(id);
    assert.equal(count, 1);
    assert.deepEqual(states, [{ kind: "checking" }, { kind }]);
  }
});
