// From the examples checkout, run node --test examples/invoice-http/test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { hash } from "node:crypto";
import { once } from "node:events";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

function run(cwd, ...args) {
  return execFileSync(process.execPath, args, { cwd, env: {}, timeout: 30_000, encoding: "utf8" });
}

function send(socketPath, path, { method = "GET", body, open, type = "application/json" } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({
      socketPath, path, method, agent: false, signal: AbortSignal.timeout(10_000),
      // A caller who supplies an account name cannot choose the server's owner.
      headers: { "content-type": type, "x-owner": "alice" },
    }, async (res) => {
      try {
        let text = "";
        for await (const chunk of res) text += chunk;
        assert.equal(res.headers["cache-control"], "no-store");
        assert.match(res.headers["content-type"], /^application\/json/);
        resolve({ status: res.statusCode, body: JSON.parse(text), headers: res.headers });
      } catch (error) {
        reject(error);
      } finally {
        req.destroy();
      }
    });
    req.on("error", reject);
    if (open) req.write(body); // Wait for a reply before finishing this chunked upload.
    else req.end(body);
  });
}

test("a Node API can save, retry and read an invoice over HTTP", async () => {
  const dir = mkdtempSync(join(tmpdir(), "invoice-"));
  const servers = [];
  try {
    const cli = fileURLToPath(new URL("../first-worker.mjs", import.meta.url));
    run(dir, cli, "--init", "--example");
    const file = join(dir, "server.mjs");
    copyFileSync(new URL("./server.mjs", import.meta.url), file);
    const { handleInvoice } = await import(pathToFileURL(file));
    const app = join(dir, "invoice-worker");
    const worker = (...args) => JSON.parse(run(app, "first-job/worker.mjs", ...args));

    // Separate listeners stand in for verified auth outcomes.
    async function as(owner, intercept = () => {}) {
      const socket = join(dir, `${servers.length}.sock`);
      assert.ok(Buffer.byteLength(socket) <= 103, "Choose a shorter TMPDIR.");
      const server = createServer((req, res) => {
        intercept(res);
        return handleInvoice(req, res, owner);
      });
      servers.push(server);
      server.listen(socket);
      await once(server, "listening");
      return (path, options) => send(socket, path, options);
    }
    const anonymous = await as(undefined);
    const alice = await as("alice");
    const bob = await as("bob");
    const statusUrl = "/invoices/november";
    const invoice = '{"id":"november","cents":[50,75,125]}';
    const other = '{"id":"november","cents":[10]}';
    const post = (user, body, options) => user("/invoices", { method: "POST", body, ...options });
    function expect(reply, status, body) {
      assert.equal(reply.status, status);
      assert.deepEqual(reply.body, body);
      if (body.statusUrl) assert.equal(reply.headers.location, body.statusUrl);
    }
    const id = (owner) => hash("sha256", JSON.stringify([owner, "november"]));
    const result = { status: "succeeded", result: { count: 3, total: 250 } };

    expect(await post(anonymous, invoice), 401, { error: "unauthenticated" });
    expect(await alice("/invoices/../invoices"), 400, { error: "invalid_target" });
    assert.equal((await alice("/invoices")).headers.allow, "POST");
    expect(await post(alice, invoice, { type: "text/plain" }), 415, { error: "json_required" });
    expect(await post(alice, '{"id":"november","cents":[10],"owner":"bob"}'), 400, { error: "invalid_invoice" });
    const limit = invoice.padEnd(16_384);
    expect(await post(alice, limit + " ", { open: true }), 413, { error: "too_large" });
    expect(await post(alice, invoice.padEnd(128 * 1024)), 413, { error: "too_large" });
    assert.deepEqual(worker("pending").ids, []);

    // Drop Carol's connection when the 202 is ready, then recover without a second submit.
    let lostStatus;
    const carolLosesReply = await as("carol", (res) => {
      res.end = () => {
        lostStatus = res.statusCode;
        res.destroy();
      };
    });
    const carol = await as("carol");
    const confirm = (body) => carol("/invoices/requests/confirm", { method: "POST", body });
    expect(await confirm(invoice), 503, { error: "status_unknown" });
    assert.deepEqual(worker("pending").ids, []);
    await assert.rejects(post(carolLosesReply, invoice), { code: "ECONNRESET" });
    assert.equal(lostStatus, 202);
    expect(await confirm(invoice), 200, { statusUrl, status: "pending" });
    assert.deepEqual(worker("pending").ids, [id("carol")]);
    assert.equal(worker("work-next", "--id", id("carol")).status, "succeeded");
    expect(await confirm(invoice), 200, { statusUrl, status: "succeeded" });
    expect(await confirm(other), 409, { error: "id_conflict" });
    expect(await carol(statusUrl), 200, result);
    assert.deepEqual(worker("pending").ids, []);

    expect(await post(alice, limit), 202, { statusUrl });
    expect(await alice(statusUrl), 202, { status: "pending" });
    expect(await anonymous(statusUrl), 401, { error: "unauthenticated" });
    expect(await bob(statusUrl), 503, { status: "unknown" });
    expect(await post(alice, invoice), 202, { statusUrl });
    expect(await post(alice, other), 409, { error: "id_conflict" });
    expect(await post(bob, other), 202, { statusUrl });

    // Target only Alice's confirmed save. Bob's job must stay pending throughout.
    assert.deepEqual(worker("pending").ids, [id("alice"), id("bob")]);
    assert.equal(worker("work-next", "--id", id("alice")).status, "succeeded");
    expect(await alice(statusUrl), 200, result);
    expect(await post(alice, invoice), 202, { statusUrl });
    expect(await post(alice, other), 409, { error: "id_conflict" });
    expect(await alice(statusUrl), 200, result);
    expect(await bob(statusUrl), 202, { status: "pending" });
    assert.deepEqual(worker("pending").ids, [id("bob")]);
  } finally {
    for (const server of servers) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    rmSync(dir, { recursive: true, force: true });
  }
});
