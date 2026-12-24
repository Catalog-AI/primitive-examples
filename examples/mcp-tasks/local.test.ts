import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { hash } from "node:crypto";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const id = "stock-320";
const request = { name: "request_stock_report", arguments: {} };
const read = { name: "read_stock_report", arguments: { id } };
const pending = { id, status: "pending" };

async function setup(t: TestContext) {
  const cwd = await mkdtemp(join(import.meta.dirname, ".stock-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  for (const file of ["risk.ts", "local.ts"])
    await copyFile(join(import.meta.dirname, file), join(cwd, file));

  function run(...args: string[]) {
    return execFileSync(process.execPath, args, { cwd, env: {}, encoding: "utf8", timeout: 10_000 });
  }
  run(join(import.meta.dirname, "../first-worker.mjs"), "--init", "--from", "./risk.ts#runRisk");

  async function session(use: (client: Client) => Promise<void>) {
    const client = new Client({ name: "plain-tools", version: "1.0.0" });
    try {
      await client.connect(new StdioClientTransport({ command: process.execPath, args: ["local.ts"], cwd }));
      await use(client);
    } finally {
      await client.close();
    }
  }

  return { run, session };
}

test("recover a stock report across stdio restarts without the Tasks extension", async (t) => {
  const { run, session } = await setup(t);
  await session(async (client) => {
    const missing = await client.callTool(read);
    assert.equal(missing.isError, true);
    assert.match(JSON.stringify(missing.content), /Unknown: .*Do not submit again/);
    assert.deepEqual((await client.callTool(request)).structuredContent, pending);
    // Discard the receipt so the next client has to recover it.
  });
  await session(async (client) => {
    assert.deepEqual((await client.callTool(read)).structuredContent, pending);
  });

  // No client or MCP server is running while the worker picks up the saved ID.
  const receipt = JSON.parse(run("first-job/worker.mjs", "work-next", "--id", id));
  const report = { stock: 320, months: 100_000, shortages: 26_805 };
  const json = JSON.stringify(report);
  assert.deepEqual(receipt, {
    id, status: "succeeded", bytes: Buffer.byteLength(json), sha256: hash("sha256", json),
  });
  await session(async (client) => {
    assert.deepEqual((await client.callTool(read)).structuredContent, { ...receipt, report });
    assert.deepEqual((await client.callTool(request)).structuredContent, receipt);
  });
  assert.deepEqual(JSON.parse(run("first-job/worker.mjs", "pending")), { ids: [], more: false });
  t.diagnostic(JSON.stringify({ ...receipt, report }));
});

test("reject the same ID and JSON value saved with different bytes", async (t) => {
  const { run, session } = await setup(t);
  const saved = run("--input-type=module", "--eval", `
    import { requestJobChecked } from "./first-job/client.mjs";
    const bytes = Buffer.from('{ "stock": 320 }');
    console.log(JSON.stringify(await requestJobChecked("${id}", bytes)));
  `);
  assert.deepEqual(JSON.parse(saved), { ok: true, receipt: pending });

  async function assertConflict() {
    await session(async (client) => {
      for (const call of [read, request]) {
        const result = await client.callTool(call);
        assert.equal(result.isError, true);
        assert.equal(result.structuredContent, undefined);
        assert.match(JSON.stringify(result.content), /Conflict: /);
        assert.doesNotMatch(JSON.stringify(result.content), /sha256|shortages/);
      }
    });
  }

  await assertConflict();
  assert.equal(JSON.parse(run("first-job/worker.mjs", "work-next", "--id", id)).status, "succeeded");
  // A valid report for the same stock now exists, but not for the approved bytes.
  await assertConflict();
  assert.deepEqual(JSON.parse(run("first-job/worker.mjs", "pending")), { ids: [], more: false });
});
