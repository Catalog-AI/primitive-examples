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

const confirmPath = "/invoices/requests/confirm";
const statusUrl = "/invoices/november";
const accepted = { status: 202, body: { statusUrl }, location: statusUrl };
const timeout = { status: 504, body: { error: "gateway_timeout" } };

async function call(server, path, body) {
  const socketPath = server.address();
  assert.equal(typeof socketPath, "string"); // Only private UNIX sockets.
  const req = request({
    socketPath, agent: false, signal: AbortSignal.timeout(10_000),
    method: body ? "POST" : "GET", path,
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
async function post(gateway, api, path, bytes, fault) {
  const serve = once(gateway, "request", { signal: AbortSignal.timeout(10_000) })
    .then(async ([req, res]) => {
      try {
        assert.equal(req.method, "POST");
        assert.equal(req.url, path);
        assert.equal(req.headers["content-length"], String(bytes.length));
        const body = await buffer(req);
        assert.deepEqual(body, bytes);
        let reply = timeout;
        if (fault !== "before") {
          const upstream = await call(api, path, body);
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
  const [reply] = await Promise.all([call(gateway, path, bytes), serve]);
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
  const savesAndReads = [];
  const account = (owner) => listen((req, res) => {
    if (req.url !== confirmPath) savesAndReads.push(`${owner} ${req.method} ${req.url}`);
    return handleInvoice(req, res, owner);
  });
  const alice = await account("alice");
  const bob = await account("bob");
  const gateway = await listen();
  const submit = (body, fault) => post(gateway, alice, "/invoices", body, fault);

  // Only a matching confirmation permits GET. Never submit from recovery.
  async function recover(api, bytes) {
    const check = await post(gateway, api, confirmPath, bytes);
    if (check.status !== 200) return check;
    const expected = `/invoices/${JSON.parse(bytes).id}`;
    assert.equal(check.location, expected);
    const { status } = check.body;
    assert.ok(status === "pending" || status === "succeeded");
    assert.deepEqual(check.body, { statusUrl: expected, status });
    return call(api, expected);
  }

  // The caller sees the same 504 for two independent invoices.
  const missing = Buffer.from('{"id":"october","cents":[7]}');
  const unknown = { status: 503, body: { error: "status_unknown" } };
  assert.deepEqual(await submit(missing, "before"), timeout);
  assert.deepEqual(await recover(alice, missing), unknown);
  assert.deepEqual(worker("pending").ids, []);
  t.diagnostic("504 before save. Confirmation returned 503 and left the queue empty.");

  const invoice = Buffer.from('{"id":"november","cents":[50,75,125]}');
  assert.deepEqual(await submit(invoice, "after"), timeout);
  const saved = worker("pending");
  assert.equal(saved.ids.length, 1);
  assert.deepEqual(await recover(alice, invoice), { status: 202, body: { status: "pending" } });
  assert.deepEqual(worker("pending"), saved);
  assert.equal(worker("work-next").status, "succeeded");
  assert.deepEqual(await recover(alice, invoice), {
    status: 200, body: { status: "succeeded", result: { count: 3, total: 250 } },
  });
  t.diagnostic("504 after save. Confirmed before each GET. One worker returned 250 cents.");

  // A guessed GET here could expose the earlier total for a different invoice.
  assert.deepEqual(await recover(bob, invoice), unknown);
  const changed = Buffer.from('{"id":"november","cents":[7]}');
  assert.deepEqual(await submit(changed, "before"), timeout);
  assert.deepEqual(await recover(alice, changed), { status: 409, body: { error: "id_conflict" } });
  assert.deepEqual(savesAndReads, [
    "alice POST /invoices", `alice GET ${statusUrl}`, `alice GET ${statusUrl}`,
  ]);
  assert.equal(worker("work-next").status, "idle");
  t.diagnostic("No resubmission. No GET for a different owner or changed amounts.");
});
