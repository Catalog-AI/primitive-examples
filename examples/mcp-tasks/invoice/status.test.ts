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

test("read one invoice across a stdio restart without submitting or running work", { timeout: 60_000 }, async t => {
  const root = await fixture(t);
  const run = (cwd: string, ...args: string[]) =>
    execFileSync(process.execPath, args, { cwd, env: {}, encoding: "utf8", timeout: 30_000 });
  run(root, fileURLToPath(new URL("../../first-worker.mjs", import.meta.url)), "--init", "--example");
  const app = join(root, "invoice-worker");
  const worker = (command: string) => JSON.parse(run(app, "first-job/worker.mjs", command));
  const { handleInvoiceRequest } = await import(pathToFileURL(join(app, "route.mjs")).href);
  async function save(owner: string, cents: number[]) {
    const request = new Request("http://demo.invalid/invoices", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "november", cents }),
    });
    const response = await handleInvoiceRequest(request, owner);
    return { status: response.status, body: await response.json() };
  }

  // Only the test app submits. Neither a failed save nor another owner's result confirms this one.
  const definition = join(app, "first-job/job.json");
  await rename(definition, definition + ".away");
  assert.deepEqual(await save("demo-owner", [50, 75, 125]), { status: 503, body: { error: "save_unknown" } });
  await rename(definition + ".away", definition);
  assert.equal((await save("other-owner", [7])).status, 202);
  assert.equal(worker("work-next").status, "succeeded");
  await session(root, client => expectState(client, "unknown"));

  const saved = { status: 202, body: { statusUrl: "/invoices/november" } };
  assert.deepEqual(await save("demo-owner", [50, 75, 125]), saved);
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

test("project only the getInvoice examples and hide malformed replies", { timeout: 15_000 }, async t => {
  const root = await fixture(t);
  const spec = JSON.parse(await readFile(new URL("../../invoice-openapi/openapi.json", import.meta.url), "utf8"));
  const get = spec.paths["/invoices/{id}"].get;
  assert.equal(get.operationId, "getInvoice");
  const example = (code: number) => get.responses[code].content["application/json"].example;
  const good = example(200);
  const replies = [
    [202, example(202)], [200, good],
    [200, { ...good, result: { ...good.result, note: "private" } }],
    [200, { ...good, result: { ...good.result, count: "private" } }],
    [200, example(202)], [202, good], [500, good],
  ];
  await mkdir(join(root, "invoice-worker"));
  await writeFile(join(root, "invoice-worker/route.mjs"), `
    const replies = ${JSON.stringify(replies)};
    export function handleInvoiceRequest(request, owner) {
      if (request.method !== "GET" || request.url !== "http://demo.invalid/invoices/november" ||
          owner !== "demo-owner" || !replies.length) throw Error("private");
      const [status, body] = replies.shift();
      return Response.json(body, { status });
    }
  `);
  await session(root, async client => {
    await expectState(client, "pending");
    await expectState(client, "succeeded");
    for (let i = 2; i <= replies.length; i++) await expectState(client, "unknown"); // Includes one throw.
  });
});
