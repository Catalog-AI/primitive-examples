import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Worker } from "node:worker_threads";
import { Hono } from "hono";
import { capacityApi } from "./app.ts";

// Simulate the provider on loopback. Only the first valid submission can start work.
const run = "run_" + "1".repeat(32);
const key = randomUUID();
let identity: string | null = "first";
let posts = 0;
let reads = 0;
let accepted: string | undefined;
let saved: { key: string; body: string } | undefined;
let output: unknown;
const provider = createServer(async (req, res) => {
  assert.equal(req.headers.authorization, "Bearer " + key);
  const send = (code: number, value: unknown) => {
    res.writeHead(code, { "Content-Type": "application/json" });
    res.end(JSON.stringify(value));
  };
  if (req.method === "GET") {
    assert.equal(req.url, "/v1/runs/" + run);
    reads++;
    return send(200, { id: run, job: "capacity", status: output ? "succeeded" : "queued", output });
  }
  assert.equal(req.method, "POST");
  assert.equal(req.url, "/v1/jobs/capacity/runs");
  let body = "";
  for await (const chunk of req) body += chunk;
  assert.deepEqual(JSON.parse(body), { input: { perMinute: 70 } });
  const intent = { key: String(req.headers["idempotency-key"]), body };
  assert.match(intent.key, /^[0-9a-f-]{36}$/);
  saved ??= intent;
  assert.deepEqual(intent, saved);
  posts++;
  if (posts === 1)
    return send(429, { error: { code: "LIMIT", message: "Pause", retryAfterSeconds: 1 } });
  if (!accepted) {
    accepted = intent.key;
    req.socket.destroy(); // Accepted, but the API never got its receipt.
    return;
  }
  assert.equal(intent.key, accepted);
  send(202, { id: run, job: "capacity", status: "queued" });
});

const dir = await mkdtemp(join(tmpdir(), "hono-capacity-"));
const database = join(dir, "requests.sqlite");
let db = new DatabaseSync(database);
try {
  provider.listen(0, "127.0.0.1");
  await once(provider, "listening");
  const address = provider.address();
  assert(address && typeof address !== "string");
  const baseUrl = "http://127.0.0.1:" + address.port;
  const open = (target = "local-v1") => new Hono().route("/capacity", capacityApi({
    db, apiKey: key, baseUrl, target,
    authenticate: async () => identity, // Test fixture only.
  }));
  let app = open();
  const id = randomUUID();
  const path = "/capacity/" + id;
  const post = (perMinute: number) => app.request(path, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ perMinute }),
  });
  const get = () => app.request(path);

  assert.equal((await post(101)).status, 400);
  assert.equal((await app.request(path, { method: "POST", body: "x".repeat(1025) })).status, 413);
  assert.equal(posts, 0);
  const limited = await post(70);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("Retry-After"), "1");
  assert.equal(posts, 1);
  console.log("429 · stopped after one submission");

  // The fixture now grants capacity. A real caller must honor the wait and decide to retry.
  await new Promise((done) => setTimeout(done, 1000));
  assert.equal((await post(70)).status, 503);
  assert.equal(posts, 2);
  db.close();
  db = new DatabaseSync(database);
  app = open();
  assert.equal((await get()).status, 409);
  assert.equal((await post(71)).status, 409);
  assert.equal((await open("other").request(path)).status, 409);
  identity = "other";
  assert.equal((await post(70)).status, 404);
  identity = "first";
  const recovered = await post(70);
  assert.equal(recovered.status, 202);
  assert.equal(recovered.headers.get("Location"), path);
  const receipt = await recovered.json();
  assert.deepEqual(receipt, { id, run });
  const repeat = await post(70);
  assert.equal(repeat.status, 200);
  assert.deepEqual(await repeat.json(), receipt);
  assert.equal(posts, 3);
  assert.equal(accepted, saved!.key);
  assert.equal(db.prepare("SELECT count(*) AS n FROM capacity").get()?.n, 1);
  assert.deepEqual(await (await get()).json(), { status: "queued" });
  console.log("202 · recovered after reopening SQLite. Duplicate returned the same receipt");

  // Release the queued work only after checking the pending response.
  const worker = new Worker(new URL("./local-worker.ts", import.meta.url), {
    workerData: JSON.parse(saved!.body).input,
  });
  [output] = await once(worker, "message");
  identity = "other";
  assert.equal((await get()).status, 404);
  identity = null;
  assert.equal((await get()).status, 401);
  assert.equal(reads, 1);
  identity = "first";
  const report = await get();
  assert.equal(report.status, 200);
  assert.match(report.headers.get("Cache-Control") ?? "", /no-store/);
  const body = await report.json();
  assert.deepEqual(body, {
    status: "succeeded",
    result: { perMinute: 70, days: 10_000, overloadedDays: 1036, peakBacklog: 281 },
  });
  console.log("200 · owner result", body);
  output = { ...body.result, perMinute: 69 };
  assert.equal((await get()).status, 502);
  console.log("404 · other owner denied. 502 · mismatched result rejected");
} finally {
  provider.closeAllConnections();
  provider.close();
  db.close();
  await rm(dir, { recursive: true, force: true });
}
