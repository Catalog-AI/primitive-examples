import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { TasksClientExtension } from "@modelcontextprotocol/client/ext/tasks";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { fixture } from "../fixture.ts";
import job from "../risk.ts";

test(
  "resume a task from a fresh stdio process without submitting another run",
  { timeout: 15000 },
  async () => {
    const cwd = await mkdtemp(join(tmpdir(), "stock-task-"));
    const local = await fixture();
    const owner = randomUUID();
    try {
      // The app owns the only submission. The MCP server only reads this receipt.
      const receipt = await local.jobs.runs.create(job.name, {
        input: { stock: 320 },
        idempotencyKey: randomUUID(),
      });
      assert.equal(receipt.id, local.id);
      assert.equal(receipt.job, job.name);

      async function connect<T>(
        user: string,
        read: (tasks: TasksClientExtension, client: Client) => Promise<T>,
        advertiseTasks = true,
      ) {
        const tasks = new TasksClientExtension();
        const client = new Client(
          { name: "stock-app", version: "1.0.0" },
          {
            versionNegotiation: { mode: { pin: "2026-07-28" } },
            extensions: advertiseTasks ? [tasks] : [],
          },
        );
        const transport = new StdioClientTransport({
          command: process.execPath,
          args: [fileURLToPath(new URL("./server.ts", import.meta.url))],
          cwd,
          env: {
            DEMO_OWNER: user,
            DEMO_RUN: receipt.id,
            DEMO_ORIGIN: local.jobs.baseUrl,
            DEMO_FIXTURE_KEY: local.fixtureKey,
          },
        });
        try {
          await client.connect(transport);
          const pid = transport.pid;
          assert.ok(pid);
          return { pid, value: await read(tasks, client) };
        } finally {
          await client.close();
        }
      }

      const call = { name: "watch_stock", arguments: {} };
      await connect(owner, (_, client) => assert.rejects(client.callTool(call), {
        code: -32021,
        data: { requiredCapabilities: { extensions: { "io.modelcontextprotocol/tasks": {} } } },
      }), false);
      const before = await connect(owner, async (tasks) => {
        const started = await tasks.callTool(call);
        const second = await tasks.callTool(call);
        assert.equal(started.kind, "task");
        assert.equal(second.kind, "task");
        await tasks.cancel(second.task.taskId);
        const watch = await tasks.get(started.task.taskId);
        assert.equal(watch.status, "working");
        return { watch, cancelledId: second.task.taskId };
      });
      const { taskId, createdAt } = before.value.watch;
      // No MCP process is running while the provider executes the calculation.
      local.release();
      const run = await local.jobs.runs.wait(receipt.id, { timeoutMs: 5000 });
      assert.equal(run.status, "succeeded");
      await connect(randomUUID(), (tasks) => assert.rejects(tasks.get(taskId), { code: -32602 }));
      const after = await connect(owner, async (tasks) => {
        assert.equal((await tasks.get(before.value.cancelledId)).status, "cancelled");
        const done = await tasks.get(taskId);
        await tasks.cancel(taskId); // A late cancellation cannot change a terminal task.
        assert.deepEqual(await tasks.get(taskId), done);
        return done;
      });
      assert.notEqual(after.pid, before.pid);
      assert.equal(after.value.taskId, taskId);
      assert.equal(after.value.createdAt, createdAt);
      assert.equal(after.value.status, "completed");
      assert.deepEqual(after.value.result.structuredContent, {
        runId: receipt.id,
        stock: 320,
        months: 100_000,
        shortages: 26_805,
      });
      assert.equal(local.posts, 1);
      console.log({ taskId, processes: [before.pid, after.pid], runId: receipt.id, posts: local.posts });
    } finally {
      await local.close();
      await rm(cwd, { recursive: true, force: true });
    }
  },
);
