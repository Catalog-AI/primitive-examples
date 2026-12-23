import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { readReport } from "./worker.mjs";

const local = "a".repeat(32);
const remote = "b".repeat(32);
const target = ["ws_" + "1".repeat(32), "prj_" + "2".repeat(32), "ver_" + "3".repeat(32)];
const receipt = { id: "run_" + "4".repeat(32), job: "inventory", versionId: target[2] };
const output = { trials: 100000, stockouts: 49415, totalShortfall: 1319085 };

// Record real Queue delivery attempts and fail just the first continuation send.
const harness = `
  import worker from "./worker.mjs";
  export default {
    async queue(batch, env) {
      const msg = batch.messages[0];
      const id = msg.body.id;
      const row = await env.DB.prepare("SELECT * FROM reports WHERE id=?").bind(id).first();
      const event = await env.DB.prepare(
        "INSERT INTO deliveries(id, msg, attempt, cursor) VALUES(?,?,?,?) RETURNING seq"
      ).bind(id, msg.id, msg.attempts, row.trials).first();
      if (id === "${local}" && event.seq === 1) {
        env = { ...env, REPORTS: { send: async () => { throw Error("send unavailable"); } } };
      }
      await worker.queue(batch, env);
      await env.DB.prepare("UPDATE deliveries SET finished=1 WHERE seq=?").bind(event.seq).run();
    }
  };
`;

async function setup(t, service) {
  const calls = [];
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: [
      { type: "ESModule", path: "harness.mjs", contents: harness },
      { type: "ESModule", path: "worker.mjs" },
      { type: "ESModule", path: "hosted.mjs" },
    ],
    compatibilityDate: "2026-11-01",
    telemetry: { enabled: false },
    d1Databases: ["DB"],
    queueProducers: { REPORTS: "reports" },
    queueConsumers: { reports: { maxBatchSize: 1, maxBatchTimeout: 0, maxRetries: 4, retryDelay: 0 } },
    bindings: service ? { ALLOW_HOSTED: "true", PRIMITIVE_API_KEY: "fixture" } : {},
    async outboundService(req) {
      calls.push({ url: req.url, method: req.method, key: req.headers.get("Idempotency-Key"),
        auth: req.headers.get("Authorization"), body: await req.text() });
      const path = new URL(req.url).pathname.slice(3);
      if (path === "/me") return Response.json({
        workspaceId: target[0], projectId: target[1], environment: "development", scopes: ["run", "read"],
      });
      if (path === "/jobs") return Response.json({ items: [{
        name: "inventory", activeVersionId: target[2],
        versions: [{ id: target[2], active: true, timeoutSeconds: 120, maxAttempts: 2 }],
      }] });
      return service ? service(path) : new Response(null, { status: 500 });
    },
  }));
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DB");
  await db.prepare(await readFile("schema.sql", "utf8")).run();
  await db.exec("CREATE TABLE deliveries(seq INTEGER PRIMARY KEY,id TEXT,msg TEXT,attempt INTEGER,cursor INTEGER,finished INTEGER)");
  const queue = await mf.getQueueProducer("REPORTS");
  async function waitFor(count) {
    for (let i = 0; i < 150; i++) {
      const { results } = await db.prepare("SELECT * FROM deliveries WHERE finished=1 ORDER BY seq").all();
      if (results.length >= count) return results;
      await sleep(50);
    }
    assert.fail(`Expected ${count} deliveries, got ${JSON.stringify(await db.prepare("SELECT * FROM deliveries").all())}`);
  }
  if (service) {
    await db.prepare(`INSERT INTO reports(id, owner, stock, workspace, project, version, approved_until)
      VALUES(?, 'store', 300, ?, ?, ?, unixepoch()+900)`).bind(remote, ...target).run();
  }
  return { db, queue, waitFor, calls };
}

test("a lost continuation retries from 25,000 and a duplicate cannot publish twice", async (t) => {
  const { db, queue, waitFor, calls } = await setup(t);
  await db.prepare("INSERT INTO reports(id, owner, stock) VALUES(?, 'store', 300)").bind(local).run();
  await db.exec("CREATE TABLE publications(id TEXT)");
  await db.prepare(`CREATE TRIGGER published AFTER UPDATE ON reports WHEN NEW.phase='done'
    BEGIN INSERT INTO publications VALUES(NEW.id); END`).run();
  assert.equal(await readReport(db, "store", local), null);
  await queue.send({ id: local });
  const events = await waitFor(4);
  assert.equal(events[0].msg, events[1].msg);
  assert.deepEqual(events.map((e) => [e.attempt, e.cursor]), [[1, 0], [2, 25000], [1, 50000], [1, 75000]]);
  await queue.send({ id: local });
  await waitFor(5);
  assert.deepEqual(await readReport(db, "store", local), { stock: 300, ...output });
  assert.equal(await readReport(db, "other", local), null);
  assert.equal(await db.prepare("SELECT count(*) FROM publications").first("count(*)"), 1);
  assert.equal(calls.length, 0);
});

test("one approved POST, then each delivery checks the saved receipt once", async (t) => {
  let reads = 0;
  const { db, queue, waitFor, calls } = await setup(t, (path) => {
    if (path === "/jobs/inventory/runs") return Response.json(receipt, { status: 202 });
    return Response.json({ ...receipt, status: ++reads === 1 ? "running" : "succeeded", output });
  });
  await queue.send({ id: remote });
  await waitFor(3);
  assert.deepEqual(await readReport(db, "store", remote), { stock: 300, ...output });
  assert.equal(await db.prepare("SELECT run_id FROM reports").first("run_id"), receipt.id);
  await queue.send({ id: remote });
  await waitFor(4);
  assert.deepEqual(calls.map((c) => c.url), [
    "/me", "/jobs", "/jobs/inventory/runs", "/me", "/runs/" + receipt.id, "/me", "/runs/" + receipt.id,
  ].map((path) => "https://primitivesystems.dev/v1" + path));
  assert.ok(calls.every((c) => c.auth === "Bearer fixture"));
  assert.equal(calls[2].key, "queue-inventory/" + remote);
  assert.deepEqual(JSON.parse(calls[2].body), { input: { seed: 41, stock: 300, trials: 100000 } });
  assert.equal(calls.filter((c) => c.method === "POST").length, 1);
});

test("an ambiguous POST stops at unconfirmed even across redelivery", async (t) => {
  const { db, queue, waitFor, calls } = await setup(t, () => new Response(null, { status: 503 }));
  await queue.send({ id: remote });
  await waitFor(2);
  assert.equal(await db.prepare("SELECT phase FROM reports").first("phase"), "unconfirmed");
  assert.equal(await readReport(db, "store", remote), null);
  assert.equal(calls.filter((c) => c.method === "POST").length, 1);
});

test("revocation during a status read prevents publication", async (t) => {
  const { db, queue, waitFor } = await setup(t, async (path) => {
    if (path === "/jobs/inventory/runs") return Response.json(receipt, { status: 202 });
    await db.prepare("UPDATE reports SET phase='revoked' WHERE id=?").bind(remote).run();
    return Response.json({ ...receipt, status: "succeeded", output });
  });
  await queue.send({ id: remote });
  await waitFor(2);
  assert.equal(await db.prepare("SELECT phase FROM reports").first("phase"), "revoked");
  assert.equal(await readReport(db, "store", remote), null);
});

test("a successful run with the wrong output exhausts the check budget without another POST", async (t) => {
  const { db, queue, waitFor, calls } = await setup(t, (path) => {
    if (path === "/jobs/inventory/runs") return Response.json(receipt, { status: 202 });
    return Response.json({ ...receipt, status: "succeeded", output: { ...output, trials: 1 } });
  });
  await queue.send({ id: remote });
  const events = await waitFor(5);
  assert.deepEqual(events.map((e) => e.attempt), [1, 2, 3, 4, 5]);
  assert.equal(await db.prepare("SELECT phase FROM reports").first("phase"), "waiting");
  assert.equal(await readReport(db, "store", remote), null);
  assert.equal(calls.filter((c) => c.method === "POST").length, 1);
});
