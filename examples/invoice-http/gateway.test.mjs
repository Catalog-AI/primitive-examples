// Run from the examples checkout with node --test examples/invoice-http/gateway.test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buffer, json } from "node:stream/consumers";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const statusUrl = "/invoices/november";
const accepted = { status: 202, body: { statusUrl }, location: statusUrl };
const timeout = { status: 504, body: { error: "gateway_timeout" } };

async function call(server, body) {
  const socketPath = server.address();
  assert.equal(typeof socketPath, "string"); // Only private UNIX sockets.
  const req = request({
    socketPath, agent: false, signal: AbortSignal.timeout(10_000),
    method: body ? "POST" : "GET", path: body ? "/invoices" : statusUrl,
    headers: { "content-type": "application/json" },
  });
  const incoming = once(req, "response");
  req.end(body);
  const [res] = await incoming;
  assert.equal(res.headers["cache-control"], "no-store");
  const reply = { status: res.statusCode, body: await json(res) };
  if (res.headers.location) reply.location = res.headers.location;
  return reply;
}

// One controlled HTTP exchange. The caller cannot choose a destination or fault.
// Wait for a real save before hiding the 202. No sleep decides which side won.
async function post(gateway, api, bytes, fault) {
  const serve = once(gateway, "request", { signal: AbortSignal.timeout(10_000) })
    .then(async ([req, res]) => {
      try {
        assert.equal(req.method, "POST");
        assert.equal(req.url, "/invoices");
        assert.equal(req.headers["content-length"], String(bytes.length));
        const body = await buffer(req);
        assert.deepEqual(body, bytes);
        let reply = timeout;
        if (fault !== "before") {
          const upstream = await call(api, body);
          if (fault === "after") assert.deepEqual(upstream, accepted);
          else reply = upstream;
        }
        if (reply.location) res.setHeader("location", reply.location);
        res.writeHead(reply.status, { "content-type": "application/json", "cache-control": "no-store" });
        res.end(JSON.stringify(reply.body));
      } catch (error) {
        res.destroy();
        throw error;
      }
    });
  const [reply] = await Promise.all([call(gateway, bytes), serve]);
  return reply;
}

test("recover one saved invoice after HTTP 504", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "gateway-"));
  const servers = [];
  t.after(async () => {
    for (const server of servers) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    rmSync(dir, { recursive: true, force: true });
  });
  async function listen(handler) {
    const socket = join(dir, servers.length + ".sock");
    assert.ok(Buffer.byteLength(socket) <= 103, "Choose a shorter TMPDIR.");
    const server = createServer(handler);
    servers.push(server);
    server.listen(socket);
    await once(server, "listening");
    return server;
  }

  const options = { env: {}, timeout: 30_000, encoding: "utf8" };
  const cli = fileURLToPath(new URL("../first-worker.mjs", import.meta.url));
  execFileSync(process.execPath, [cli, "--init", "--example"], { ...options, cwd: dir });
  const file = join(dir, "server.mjs");
  copyFileSync(new URL("./server.mjs", import.meta.url), file);
  const { handleInvoice } = await import(pathToFileURL(file));
  const worker = (action) => JSON.parse(execFileSync(process.execPath,
    ["first-job/worker.mjs", action], { ...options, cwd: join(dir, "invoice-worker") }));

  // Private listeners stand in for two server-verified accounts.
  const alice = await listen((req, res) => handleInvoice(req, res, "alice"));
  const bob = await listen((req, res) => handleInvoice(req, res, "bob"));
  const gateway = await listen();
  const invoice = Buffer.from('{"id":"november","cents":[50,75,125]}');
  const submit = (body, fault) => post(gateway, alice, body, fault);

  // Test-only probes. A missing invoice and an inaccessible invoice both give 503.
  assert.deepEqual(await submit(invoice, "before"), timeout);
  assert.deepEqual(worker("pending").ids, []);
  assert.deepEqual(await call(alice), { status: 503, body: { status: "unknown" } });
  assert.deepEqual(await submit(invoice, "after"), timeout);
  assert.equal(worker("pending").ids.length, 1);
  t.diagnostic("Same 504, first with zero saved jobs and then with one.");

  // Recovery uses the same account, ID and original bytes. Only 202 permits polling.
  assert.deepEqual(await submit(invoice), accepted);
  assert.deepEqual(await call(alice), { status: 202, body: { status: "pending" } });
  assert.equal(worker("work-next").status, "succeeded");
  const result = { status: 200, body: { status: "succeeded", result: { count: 3, total: 250 } } };
  assert.deepEqual(await call(alice), result);
  assert.deepEqual(await submit(invoice), accepted);
  assert.deepEqual(await call(alice), result);
  assert.deepEqual(await call(bob), { status: 503, body: { status: "unknown" } });

  // Negative control. Guessing the URL after a timeout can show an older result.
  const changed = Buffer.from('{"id":"november","cents":[7]}');
  assert.deepEqual(await submit(changed, "before"), timeout);
  assert.deepEqual(await call(alice), result);
  assert.deepEqual(await submit(changed), { status: 409, body: { error: "id_conflict" } });
  assert.equal(worker("work-next").status, "idle");
  t.diagnostic("One 250-cent result. Replaying the changed request stopped at 409.");
});
