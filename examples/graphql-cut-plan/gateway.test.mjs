import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { json, text } from "node:stream/consumers";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { graphql } from "graphql";
import { Agent, fetch } from "undici";
import { classify, cutClient } from "./client.mjs";
import { plan } from "./plan.mjs";
import { resolvers, schema } from "./schema.mjs";

const cli = fileURLToPath(import.meta.resolve("@primitivesystemsdev/first-worker/examples/first-worker.mjs"));
const run = (...args) => execFileSync(process.execPath, args, { env: {}, encoding: "utf8", timeout: 5000 });
const worker = (...args) => JSON.parse(run("first-job/worker.mjs", ...args));

test("a 504 and a disconnected retry leave one recoverable cut plan", { timeout: 20_000 }, async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "cuts-"));
  process.chdir(dir); // Keep Unix socket names short even under a long TMPDIR.
  const servers = [];
  const agents = [];
  const clients = new Set();
  t.after(async () => {
    for (const client of clients) client.stop();
    await Promise.all(agents.map(agent => agent.destroy()));
    await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))));
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  });

  copyFileSync(new URL("./plan.mjs", import.meta.url), "plan.mjs");
  run(cli, "--init", "--from", "./plan.mjs#plan");
  const jobs = await import(pathToFileURL(join(dir, "first-job/client.mjs")));
  const rootValue = resolvers(jobs);

  // Real HTTP on private sockets. Only this fixture can submit requests.
  async function listen(socket, handler) {
    const server = createServer((req, res) => handler(req, res).catch(() => res.destroy()));
    servers.push(server);
    server.listen(socket);
    await once(server, "listening");
  }
  function transport(socketPath) {
    const dispatcher = new Agent({ socketPath });
    agents.push(dispatcher);
    return (url, init) => fetch(url, { ...init, dispatcher });
  }
  const uri = "http://shop.test/graphql";
  function connect() {
    const client = cutClient({ uri, fetch: transport("gateway.sock") });
    clients.add(client);
    return client;
  }

  const upstream = transport("app.sock");
  let offline = false;
  const dropped = [];
  const statuses = [];
  const attempts = [];
  function gatewayTimeout(res) {
    res.writeHead(504, { "Content-Type": "text/html" }).end("<h1>Gateway Timeout</h1>");
  }
  const abort = new AbortController();
  const disconnected = Promise.withResolvers();
  let shop = "shop1"; // Fixed server-side identity, never a GraphQL argument.
  await listen("app.sock", async (req, res) => {
    const { query, variables, operationName } = await json(req);
    const result = await graphql({
      schema, source: query, variableValues: variables, operationName,
      rootValue, contextValue: { shop },
    });
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result));
  });
  await listen("gateway.sock", async (req, res) => {
    const body = await text(req);
    if (offline) {
      dropped.push(JSON.parse(body).operationName);
      return gatewayTimeout(res);
    }
    const reply = await upstream(uri, {
      method: "POST", headers: { "Content-Type": "application/json" }, body,
    });
    const result = await reply.json();
    statuses.push(reply.status);
    // Inject faults only after the resolver has saved a pending receipt.
    if (result.data?.planCuts?.state === "pending") {
      attempts.push(body);
      if (attempts.length === 1) return gatewayTimeout(res);
      if (attempts.length === 2) {
        res.once("close", () => disconnected.resolve(!res.writableFinished));
        abort.abort(); // Client leaves before the gateway sends the second receipt.
        return;
      }
    }
    res.writeHead(reply.status, { "Content-Type": "application/json" }).end(JSON.stringify(result));
  });

  // Keep this intent before sending. A real client needs it across reloads.
  const intent = { id: "batch-7", length: 10, cuts: [6, 5, 3, 2, 2, 2] };
  const first = connect();
  await assert.rejects(first.submit(intent, AbortSignal.abort()), e => e.name === "AbortError");
  assert.equal(statuses.length, 0);
  await assert.rejects(first.submit(intent, abort.signal), error =>
    error.name === "AbortError" && classify(error) === "UNKNOWN");
  assert.equal(await disconnected.promise, true);
  first.stop();
  clients.delete(first);
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0], attempts[1]);
  assert.deepEqual(worker("summary"), { pending: 1, completed: 0 });
  t.diagnostic("504 → retry → disconnected before acknowledgement. Status unknown, one pending request.");

  const fresh = connect();
  const receipt = await fresh.submit(structuredClone(intent));
  assert.equal(receipt.id, intent.id);
  assert.equal(receipt.state, "pending");
  assert.equal(attempts[2], attempts[0]);
  assert.equal((await fresh.read(intent.id)).bars, null);
  await assert.rejects(fresh.submit({ ...intent, cuts: [9] }), e => classify(e) === "CONFLICT");
  await assert.rejects(fresh.submit({ ...intent, id: "invalid", cuts: [11] }), e => classify(e) === "INVALID");
  assert.deepEqual(worker("summary"), { pending: 1, completed: 0 });

  const saved = worker("work-next");
  assert.equal(saved.id, "shop1.batch-7");
  assert.equal(saved.status, "succeeded");
  assert.deepEqual(worker("summary"), { pending: 0, completed: 1 });
  assert.equal(worker("work-next").status, "idle");

  // The worker has exited. Break one read without touching the saved database.
  renameSync("first-job/worker.mjs", "offline.mjs");
  try {
    await assert.rejects(fresh.read(intent.id), e =>
      e.errors?.[0]?.extensions.code === "UNCONFIRMED" && classify(e) === "UNKNOWN");
    assert.equal(statuses.at(-1), 200);
  } finally {
    renameSync("offline.mjs", "first-job/worker.mjs");
  }
  t.diagnostic("HTTP 200 with a GraphQL error. Status still unknown, no new request.");

  shop = "shop2";
  await assert.rejects(connect().read(intent.id), e => e.errors?.[0]?.extensions.code === "UNCONFIRMED");
  shop = "shop1";
  assert.equal((await fresh.submit(intent)).state, "succeeded");
  const result = await fresh.read(intent.id);
  assert.equal(result.id, intent.id);
  assert.equal(result.state, "succeeded");
  assert.deepEqual(result.bars, [[6, 2, 2], [5, 3, 2]]);
  assert.deepEqual(worker("summary"), { pending: 0, completed: 1 });
  t.diagnostic("Recovered batch-7 on two bars [6,2,2] [5,3,2]. One saved result, worker idle.");

  // Same 504 before forwarding. Retry only PlanCuts, at most once.
  offline = true;
  const unknown = e => e.statusCode === 504 && classify(e) === "UNKNOWN";
  await assert.rejects(fresh.read(intent.id), unknown);
  await assert.rejects(fresh.submit({ ...intent, id: "batch-8" }), unknown);
  assert.deepEqual(dropped, ["CutPlan", "PlanCuts", "PlanCuts"]);
  assert.deepEqual(worker("summary"), { pending: 0, completed: 1 });
  t.diagnostic("504 before forwarding. One query, two mutation attempts, no new request.");
});

test("a cancellation between attempts stops the second send", { timeout: 5_000 }, async t => {
  const controller = new AbortController();
  let sends = 0;
  const client = cutClient({
    uri: "http://shop.test/graphql",
    async fetch() {
      sends++;
      // Queue the cancellation before RetryLink schedules its timer.
      setTimeout(() => controller.abort(), 0);
      return new Response("<h1>Gateway Timeout</h1>", {
        status: 504, headers: { "content-type": "text/html" },
      });
    },
  });
  t.after(() => client.stop());
  const intent = { id: "cancelled", length: 10, cuts: [5] };
  await assert.rejects(client.submit(intent, controller.signal), e => e.name === "AbortError");
  assert.equal(sends, 1);
});

test("the worker checks the stock and piece sizes independently", () => {
  for (const length of [0, 1.5, 1_000_001]) {
    assert.throws(() => plan({ length, cuts: [1] }), /whole pieces/);
  }
  for (const cuts of [[], [0], [11], [1.5], ["2"], Array(13).fill(1)]) {
    assert.throws(() => plan({ length: 10, cuts }), /whole pieces/);
  }
  assert.deepEqual(plan({ length: 10, cuts: Array(12).fill(10) }), Array(12).fill([10]));
});
