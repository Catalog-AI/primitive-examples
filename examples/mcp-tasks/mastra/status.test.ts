import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { MCPClient } from "@mastra/mcp";

const id = "route-demo-1";

test("Mastra checks one approved job, then checks again after a restart", async (t) => {
  // Resolve the copied server's dependencies from mcp-tasks, as in the standalone example.
  const project = await mkdtemp(join(import.meta.dirname, "..", ".status with spaces "));
  t.after(() => rm(project, { recursive: true, force: true }));
  const worker = join(project, "forecast-worker");

  function run(cwd: string, args: string[], input?: Uint8Array) {
    execFileSync(process.execPath, args, { cwd, env: {}, input, stdio: "pipe", timeout: 70_000 });
  }
  run(project, [join(import.meta.dirname, "../../first-worker.mjs"), "--init", "--forecast"]);
  const server = join(worker, "status.ts");
  await copyFile(join(import.meta.dirname, "../status.ts"), server);

  const configFile = join(project, ".mastracode", "mcp.json");
  await mkdir(join(project, ".mastracode"), { mode: 0o700 });
  await writeFile(configFile, JSON.stringify({
    mcpServers: { forecast: { command: process.execPath, args: [server] } },
  }), { mode: 0o600 });

  // Each check reads the project config and starts a new client and server.
  async function check() {
    const { mcpServers } = JSON.parse(await readFile(configFile, "utf8"));
    const client = new MCPClient({ id: randomUUID(), servers: mcpServers });
    try {
      const tools = await client.listTools();
      assert.deepEqual(Object.keys(tools), ["forecast_check_job"]);
      const tool = tools.forecast_check_job;
      assert.ok(tool?.execute);
      return await tool.execute({});
    } finally {
      await client.disconnect();
    }
  }

  // The operator saves the job once and approves its ID and exact bytes.
  const sample = await readFile(join(worker, "sample.json"));
  const inputFile = join(worker, "approved-input.json");
  run(worker, ["route-demo.mjs", "save"]);
  await writeFile(join(worker, "approved-id.txt"), `${id}\n`, { mode: 0o600 });

  // Same JSON value, different bytes.
  await writeFile(inputFile, Buffer.concat([sample, Buffer.from(" ")]), { mode: 0o600 });
  assert.deepEqual(await check(), { status: "conflict" });

  // Exact equality also proves that the reply carries nothing but the status.
  await writeFile(inputFile, sample);
  assert.deepEqual(await check(), { status: "pending" });

  run(worker, ["first-job/worker.mjs", "work-checked", id, "--timeout-ms", "60000"], sample);
  assert.deepEqual(await check(), { status: "succeeded" });
});
