// From examples/mcp-tasks after npm ci --ignore-scripts, run node --test invoice/status.test.ts
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const name = "read_demo_invoice_status";
const statusUrl = "/invoices/november";
const confirmPath = "/invoices/requests/confirm";
const cents = [50, 75, 125];

async function fixture(t: TestContext) {
  // Use this package's locked dependencies, never an existing invoice-worker.
  const root = await mkdtemp(join(import.meta.dirname, ".demo-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await copyFile(new URL("./status.ts", import.meta.url), join(root, "status.ts"));
  await writeFile(join(root, "route.mjs"), 'throw Error("Unexpected import from cwd")');
  return root;
}

async function session(root: string, use: (client: Client) => Promise<void>) {
  const client = new Client(
    { name: "invoice-demo", version: "1.0.0" },
    { versionNegotiation: { mode: { pin: "2026-07-28" } } },
  );
  const transport = new StdioClientTransport({ command: process.execPath, args: ["status.ts"], cwd: root });
  let pid: number | null;
  try {
    await client.connect(transport);
    pid = transport.pid;
    assert.ok(pid);
    await use(client);
  } finally {
    await client.close();
  }
  assert.throws(() => process.kill(pid, 0), { code: "ESRCH" }); // Probe only. No signal sent.
  return pid;
}

async function expectState(client: Client, status: "pending" | "succeeded" | "unknown") {
  const result = await client.callTool({ name, arguments: {} });
  const unknown = status === "unknown";
  assert.equal(Boolean(result.isError), unknown);
  assert.deepEqual(result.structuredContent, unknown ? undefined : { status });
  const text = unknown ? "Invoice status unknown." : JSON.stringify({ status });
  assert.deepEqual(result.content, [{ type: "text", text }]);
}

// A real generated worker with its own empty queue.
async function generated(t: TestContext) {
  const root = await fixture(t);
  const run = (cwd: string, ...args: string[]) =>
    execFileSync(process.execPath, args, { cwd, env: {}, encoding: "utf8", timeout: 30_000 });
  run(root, fileURLToPath(new URL("../../first-worker.mjs", import.meta.url)), "--init", "--example");
  const app = join(root, "invoice-worker");
  const worker = (command: string) => JSON.parse(run(app, "first-job/worker.mjs", command));
  const { handleInvoiceRequest } = await import(pathToFileURL(join(app, "route.mjs")).href);
  const post = (path: string) => async (owner: string, amounts: number[]) => {
    const request = new Request(`http://demo.invalid${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "november", cents: amounts }),
    });
    const response = await handleInvoiceRequest(request, owner);
    return { status: response.status, body: await response.json() };
  };
  return { root, app, worker, save: post("/invoices"), confirm: post(confirmPath) };
}

test("read one invoice across a stdio restart without submitting or running work", { timeout: 60_000 }, async t => {
  const { root, app, worker, save, confirm } = await generated(t);

  // Checking a missing invoice must not create it.
  await session(root, client => expectState(client, "unknown"));
  assert.deepEqual(await confirm("demo-owner", cents), { status: 503, body: { error: "status_unknown" } });
  assert.deepEqual(worker("pending").ids, []);

  // Only the test app submits. Neither a failed save nor another owner's identical invoice confirms this one.
  const definition = join(app, "first-job/job.json");
  await rename(definition, definition + ".away");
  assert.deepEqual(await save("demo-owner", cents), { status: 503, body: { error: "save_unknown" } });
  await rename(definition + ".away", definition);
  assert.equal((await save("other-owner", cents)).status, 202);
  assert.equal(worker("work-next").status, "succeeded");
  await session(root, client => expectState(client, "unknown"));
  assert.deepEqual(worker("pending").ids, []);

  assert.deepEqual(await save("demo-owner", cents), { status: 202, body: { statusUrl } });
  assert.deepEqual(await save("demo-owner", [1]), { status: 409, body: { error: "id_conflict" } });
  const before = await session(root, async client => {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(tool => tool.name), [name]);
    assert.equal(tools[0].annotations?.readOnlyHint, true);
    assert.equal(tools[0].annotations?.openWorldHint, false);
    assert.deepEqual(tools[0].inputSchema.properties ?? {}, {});
    assert.equal(tools[0].inputSchema.additionalProperties, false);
    for (const key of ["id", "owner", "url", "path", "total", "cents"]) {
      const refused = await client.callTool({ name, arguments: { [key]: "private-value" } });
      assert.equal(refused.isError, true);
      assert.doesNotMatch(JSON.stringify(refused), /private-value/);
    }
    await expectState(client, "pending");
  });
  assert.equal(worker("pending").ids.length, 1);
  assert.equal(worker("work-next").status, "succeeded");
  const after = await session(root, client => expectState(client, "succeeded"));
  assert.notEqual(before, after);
  assert.equal(worker("work-next").status, "idle");
});

test("never report an older job with the same ID and different amounts", { timeout: 60_000 }, async t => {
  const { root, worker, save, confirm } = await generated(t);
  // The count and total match the demo invoice, so a result alone could not tell them apart.
  const older = [100, 100, 50];
  assert.equal((await save("demo-owner", older)).status, 202);
  await session(root, async client => {
    await expectState(client, "unknown");
    assert.equal(worker("pending").ids.length, 1);
    assert.equal(worker("work-next").status, "succeeded");
    assert.deepEqual(await confirm("demo-owner", older), { status: 200, body: { statusUrl, status: "succeeded" } });
    assert.deepEqual(await confirm("demo-owner", cents), { status: 409, body: { error: "id_conflict" } });
    await expectState(client, "unknown");
  });
  assert.equal(worker("work-next").status, "idle");
});

test("call only confirmInvoice and hide malformed replies", { timeout: 15_000 }, async t => {
  const root = await fixture(t);
  const spec = JSON.parse(await readFile(new URL("../../invoice-openapi/openapi.json", import.meta.url), "utf8"));
  const operation = spec.paths[confirmPath].post;
  assert.equal(operation.operationId, "confirmInvoice");
  assert.ok(operation.responses[200]);
  assert.equal(operation.responses[202], undefined); // It confirms a job. It never accepts one.

  const good = { statusUrl, status: "succeeded" };
  const replies = [
    [200, { statusUrl, status: "pending" }, statusUrl], [200, good, statusUrl],
    [202, good, statusUrl], [409, good, statusUrl], [500, good, statusUrl],
    [200, good, null], [200, good, "/invoices/december"], [200, good, `http://demo.invalid${statusUrl}`],
    [200, { status: "succeeded" }, statusUrl],
    [200, { ...good, statusUrl: "/invoices/december" }, statusUrl],
    [200, { ...good, status: "private" }, statusUrl],
    [200, { ...good, result: { count: 3, total: 250 } }, statusUrl],
    [200, "private, not JSON", statusUrl],
  ];
  await mkdir(join(root, "invoice-worker"));
  await writeFile(join(root, "invoice-worker/route.mjs"), `
    const replies = ${JSON.stringify(replies)};
    const invoice = ${JSON.stringify(JSON.stringify({ id: "november", cents }))};
    export async function handleInvoiceRequest(request, owner) {
      if (request.method !== "POST" || request.url !== "http://demo.invalid${confirmPath}" ||
          request.headers.get("content-type") !== "application/json" || await request.text() !== invoice ||
          owner !== "demo-owner" || !replies.length) throw Error("private");
      const [status, body, location] = replies.shift();
      return new Response(typeof body === "string" ? body : JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json", ...(location && { location }) },
      });
    }
  `);
  await session(root, async client => {
    await expectState(client, "pending");
    await expectState(client, "succeeded");
    for (let i = 2; i <= replies.length; i++) await expectState(client, "unknown"); // Includes one throw.
  });
});
