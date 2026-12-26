import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { comparePrices } from "./jobs/lib/price-audit.ts";

test("a price check survives a lost receipt and two Nuxt restarts", { timeout: 30_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "feed-audit-"));
  const db = join(dir, "app.sqlite");
  t.after(() => rm(dir, { recursive: true, force: true }));

  const receipt = { id: "run_local", job: "price-audit" };
  const submissions = [];
  let result = { status: "queued" };
  let reads = 0;
  const provider = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.method === "POST" && req.url === "/v1/jobs/price-audit/runs") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const key = req.headers["idempotency-key"];
      submissions.push({ key, body });
      if (submissions.length === 1) return res.destroy();
      if (!key || submissions[0].key !== key || submissions[0].body !== body)
        return res.writeHead(409).end();
      return res.end(JSON.stringify({ ...receipt, status: "queued" }));
    }
    if (req.method === "GET" && req.url === "/v1/runs/" + receipt.id) {
      reads++;
      return res.end(JSON.stringify({ ...receipt, ...result }));
    }
    res.writeHead(400).end();
  });
  provider.listen(0, "127.0.0.1");
  await once(provider, "listening");
  t.after(() => new Promise(resolve => provider.close(resolve)));

  let child;
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exit = once(child, "exit");
    child.kill("SIGKILL"); // Abruptly stop only this test's Nuxt child.
    await exit;
  }
  t.after(stop);
  async function boot() {
    await stop();
    child = spawn(process.execPath, [".output/server/index.mjs"], {
      env: {
        NODE_ENV: "production", NITRO_HOST: "127.0.0.1", NITRO_PORT: "0",
        AUDIT_FIXTURE_DB: db, AUDIT_FIXTURE_PORT: String(provider.address().port),
      },
      stdio: ["ignore", "pipe", "inherit"],
    });
    for await (const line of createInterface({ input: child.stdout })) {
      const match = line.match(/^Listening on (http:\/\/127\.0\.0\.1:\d+)$/);
      if (match) return match[1];
    }
    throw new Error("Nuxt stopped before listening. Run npm run build first.");
  }

  let base = await boot();
  const send = (method, path, cookie) => fetch(base + "/api/" + path, {
    method, headers: cookie ? { cookie } : {}, signal: AbortSignal.timeout(4000),
  });
  async function session() {
    const response = await send("POST", "session");
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie").split(";")[0];
  }

  const alice = await session();
  const bob = await session();
  assert.equal((await send("POST", "audits")).status, 401);
  assert.equal((await send("POST", "audits", "audit_session=unissued")).status, 401);
  const lost = await send("POST", "audits", alice);
  assert.equal(lost.status, 503);
  const { id, status } = await lost.json();
  assert.equal(status, "unconfirmed");
  const path = "audits/" + id;
  function persisted() {
    const saved = new DatabaseSync(db, { readOnly: true });
    try {
      return saved.prepare("SELECT receipt, ticket, snapshot FROM audits WHERE id=?").get(id);
    } finally {
      saved.close();
    }
  }
  assert.equal(persisted().receipt, null);
  assert.equal(persisted().ticket, submissions[0].key);
  assert.deepEqual(JSON.parse(persisted().snapshot), JSON.parse(submissions[0].body).input);

  base = await boot();
  assert.deepEqual(await (await send("GET", path, alice)).json(), { status: "unconfirmed" });
  const wrongSession = await fetch(base + "/api/audits", {
    method: "POST", headers: { cookie: bob, "x-audit-id": id },
  });
  assert.equal(wrongSession.status, 404);
  assert.equal(submissions.length, 1);
  const recovered = await send("POST", "audits", alice);
  assert.equal(recovered.status, 202);
  assert.deepEqual(await recovered.json(), { id });
  assert.equal(submissions.length, 2);
  assert.deepEqual(submissions[0], submissions[1]);
  assert.ok(submissions[0].key);
  assert.equal(reads, 0);
  assert.equal(persisted().receipt, receipt.id);

  base = await boot();
  assert.equal(persisted().receipt, receipt.id);
  assert.equal((await send("GET", path, bob)).status, 404);
  assert.equal(reads, 0);
  assert.deepEqual(await (await send("POST", "audits", alice)).json(), { id });
  assert.equal(submissions.length, 2);
  assert.deepEqual(await (await send("GET", path, alice)).json(), { status: "queued" });

  // The test process stands in for the worker. Run the shared calculation only now.
  const { summary } = comparePrices(JSON.parse(submissions[0].body).input);
  assert.equal(summary.review, 0);
  result = { status: "succeeded", output: { currency: "USD", compared: summary.compared, changed: summary.changed } };
  const report = await send("GET", path, alice);
  assert.match(report.headers.get("cache-control"), /no-store/);
  assert.deepEqual(await report.json(), { status: "succeeded", compared: 2, changed: 1 });
  assert.equal((await send("GET", path, bob)).status, 404);
  assert.equal(reads, 2);
  result = { status: "succeeded", output: null };
  assert.deepEqual(await (await send("GET", path, alice)).json(), { status: "result_unavailable" });
  result = { status: "failed" };
  assert.deepEqual(await (await send("GET", path, alice)).json(), { status: "failed" });
});
