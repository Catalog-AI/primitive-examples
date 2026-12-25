import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFile, mkdtemp, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const id = "route-demo-1";

async function setup(t: TestContext, prefix = ".status-") {
  // Stay below this package so the copied status.ts can resolve its dependencies.
  const root = await mkdtemp(join(import.meta.dirname, prefix));
  t.after(() => rm(root, { recursive: true, force: true }));
  const elsewhere = await mkdtemp(join(tmpdir(), "status-cwd-"));
  t.after(() => rm(elsewhere, { recursive: true, force: true }));
  const worker = join(root, "forecast-worker");

  function run(cwd: string, args: string[], input?: Uint8Array) {
    return execFileSync(process.execPath, args, {
      cwd, env: {}, encoding: "utf8", input, timeout: 70_000,
    });
  }
  run(root, [join(import.meta.dirname, "../first-worker.mjs"), "--init", "--forecast"]);
  await copyFile(join(import.meta.dirname, "status.ts"), join(worker, "status.ts"));

  const sample = await readFile(join(worker, "sample.json"));
  const idFile = join(worker, "approved-id.txt");
  const inputFile = join(worker, "approved-input.json");
  async function approve() {
    await rm(idFile, { force: true });
    await rm(inputFile, { force: true });
    await writeFile(idFile, `${id}\n`, { mode: 0o600 });
    await writeFile(inputFile, sample, { mode: 0o600 });
  }
  await approve();

  // Everything the server sent, including stderr, must omit the key, location and input.
  function assertPrivate(seen: string) {
    const input = sample.toString().trim();
    for (const secret of [id, basename(root), input, JSON.stringify(input).slice(1, -1)]) {
      assert.equal(seen.includes(secret), false, "server output contains private data");
    }
  }

  async function session(use: (client: Client) => Promise<void>) {
    const client = new Client({ name: "status-test", version: "1.0.0" });
    const transport = new StdioClientTransport({
      command: process.execPath, args: [join(worker, "status.ts")], cwd: elsewhere, stderr: "pipe",
    });
    let stderr = "";
    transport.stderr?.on("data", (chunk) => { stderr += String(chunk); });
    try {
      await client.connect(transport);
      await use(client);
    } finally {
      await client.close();
    }
    assertPrivate(stderr);
  }

  async function expectStatus(client: Client, status: string) {
    const result = await client.callTool({ name: "check_job", arguments: {} });
    assert.notEqual(result.isError, true);
    assert.deepEqual(result.structuredContent, { status });
    assert.deepEqual(result.content, [{ type: "text", text: JSON.stringify({ status }) }]);
    assertPrivate(JSON.stringify(result));
  }

  return {
    sample, idFile, inputFile, worker, approve, assertPrivate, session, expectStatus,
    run: (args: string[], input?: Uint8Array) => run(worker, args, input),
    launch: (status: string) => session((client) => expectStatus(client, status)),
  };
}

test("follow one job from another directory without changing the queue", async (t) => {
  const s = await setup(t);
  const database = join(s.worker, "first-job", "requests.sqlite");
  await s.launch("unknown");
  await assert.rejects(readFile(database), { code: "ENOENT" });

  s.run(["route-demo.mjs", "save"]);
  const before = s.run(["first-job/worker.mjs", "pending"]);
  assert.ok(before.includes(id));
  const original = await readFile(database);

  await s.session(async (client) => {
    const { tools } = await client.listTools();
    s.assertPrivate(JSON.stringify(tools));
    assert.deepEqual(tools.map((tool) => tool.name), ["check_job"]);
    assert.equal(tools[0]?.inputSchema.additionalProperties, false);
    assert.deepEqual(tools[0]?.annotations, {
      readOnlyHint: true, idempotentHint: true, openWorldHint: false, destructiveHint: false,
    });

    await s.expectStatus(client, "pending");
    const refused = await client
      .callTool({ name: "check_job", arguments: { extra: "value" } })
      .catch((error: unknown) => ({ isError: true, structuredContent: undefined, content: String(error) }));
    assert.equal(refused.isError, true);
    assert.equal(refused.structuredContent, undefined);
    s.assertPrivate(JSON.stringify(refused));
    // The refusal came from a server that still works.
    await s.expectStatus(client, "pending");
  });

  // Same ID and JSON value, different bytes.
  await writeFile(s.inputFile, Buffer.concat([s.sample, Buffer.from(" ")]));
  await s.launch("conflict");
  await s.approve();
  assert.equal(s.run(["first-job/worker.mjs", "pending"]), before);
  assert.deepEqual(await readFile(database), original);

  s.run(["first-job/worker.mjs", "work-checked", id, "--timeout-ms", "60000"], s.sample);
  const finished = await readFile(database);
  await s.launch("succeeded");
  assert.deepEqual(await readFile(database), finished);
  assert.deepEqual(JSON.parse(s.run(["first-job/worker.mjs", "pending"])), { ids: [], more: false });
});

test("the VS Code task checks one job and never changes the queue", async (t) => {
  const s = await setup(t, ".status-task with spaces ");
  const root = dirname(s.worker);
  const database = join(s.worker, "first-job", "requests.sqlite");
  await copyFile(join(import.meta.dirname, "check-status.ts"), join(root, "check-status.ts"));
  const config = JSON.parse(await readFile(
    new URL("../agent-job/editor/tasks.json", import.meta.url), "utf8",
  ));
  const folder = "${workspaceFolder}";
  assert.deepEqual(config, {
    version: "2.0.0",
    tasks: [{
      label: "Check saved forecast", type: "process", command: "node",
      args: [folder + "/check-status.ts"], options: { cwd: folder }, problemMatcher: [],
    }],
  });

  const [task] = config.tasks;
  const expand = (value: string) => value.replaceAll(folder, () => root);
  async function check(status: string, code: number) {
    const before = await readFile(database);
    const result = spawnSync(task.command, task.args.map(expand), {
      cwd: expand(task.options.cwd), env: { PATH: dirname(process.execPath) },
      encoding: "utf8", timeout: 30_000,
    });
    assert.ifError(result.error);
    assert.equal(result.stderr, "");
    assert.equal(result.status, code);
    assert.equal(result.stdout, JSON.stringify({ status }) + "\n");
    assert.deepEqual(await readFile(database), before);
  }

  s.run(["route-demo.mjs", "save"]);
  await check("pending", 0);
  await writeFile(s.inputFile, Buffer.concat([s.sample, Buffer.from(" ")]));
  await check("conflict", 1);
  await s.approve();
  s.run(["first-job/worker.mjs", "work-checked", id, "--timeout-ms", "60000"], s.sample);
  await check("succeeded", 0);
  await rm(s.idFile);
  await check("unknown", 1);
});

test("answer unknown without a valid, unchanged approval", async (t) => {
  const s = await setup(t);
  s.run(["route-demo.mjs", "save"]);
  await s.launch("pending");

  const invalid: [string, () => Promise<void>][] = [
    ["missing key", () => rm(s.idFile)],
    ["missing input", () => rm(s.inputFile)],
    ["empty key", () => writeFile(s.idFile, "")],
    ["two keys", () => writeFile(s.idFile, `${id}\nother\n`)],
    ["oversize key", () => writeFile(s.idFile, "a".repeat(65))],
    ["invalid key", () => writeFile(s.idFile, "demo/report")],
    ["invalid UTF-8", () => writeFile(s.inputFile, Buffer.from([34, 255, 34]))],
    ["empty input", () => writeFile(s.inputFile, "")],
    ["invalid JSON", () => writeFile(s.inputFile, "{")],
    // Still valid JSON, so only the size limit prevents a conflict reply.
    ["oversize input", () => writeFile(s.inputFile, Buffer.concat([s.sample, Buffer.alloc(262_144, " ")]))],
    ["symlinked input", async () => {
      await rename(s.inputFile, `${s.inputFile}.real`);
      await symlink(`${s.inputFile}.real`, s.inputFile);
    }],
  ];
  for (const [name, change] of invalid) {
    await t.test(name, async () => {
      await s.approve();
      await change();
      await s.launch("unknown");
    });
  }

  const revoked: [string, () => Promise<void>][] = [
    ["key removed after launch", () => rm(s.idFile)],
    ["input changed after launch", () => writeFile(s.inputFile, Buffer.concat([s.sample, Buffer.from(" ")]))],
  ];
  for (const [name, change] of revoked) {
    await t.test(name, async () => {
      await s.approve();
      await s.session(async (client) => {
        await s.expectStatus(client, "pending");
        await change();
        await s.expectStatus(client, "unknown");
        // Restoring the files is not enough. The operator must restart.
        await s.approve();
        await s.expectStatus(client, "unknown");
      });
      await s.launch("pending");
    });
  }
});
