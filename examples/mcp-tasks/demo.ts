import assert from "node:assert/strict";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { TasksClientExtension, TASKS_EXTENSION_ID } from "@modelcontextprotocol/client/ext/tasks";
import { fixture } from "./fixture.ts";
import { stockServer } from "./server.ts";

export async function session(fault?: "failed" | "wrong-id", ttlMs?: number) {
  const local = await fixture(fault);
  const { handler, store } = stockServer(local.jobs, 320, ttlMs);
  const tasks = new TasksClientExtension();
  const client = new Client(
    { name: "planner", version: "1.0.0" },
    {
      versionNegotiation: { mode: { pin: "2026-07-28" } },
      extensions: [tasks],
    },
  );
  const close = async () => {
    store.close();
    await client.close();
    await handler.close();
    await local.close();
  };
  try {
    const transport = new StreamableHTTPClientTransport(new URL("http://127.0.0.1/mcp"), {
      fetch: (url, init) => handler.fetch(new Request(url, init)),
    });
    await client.connect(transport);
    assert.ok(TASKS_EXTENSION_ID in (client.getServerCapabilities()?.extensions ?? {}));
    return { tasks, local, close };
  } catch (error) {
    await close();
    throw error;
  }
}

export const call = { name: "stock_risk", arguments: { stock: 320 } };
export async function demo() {
  const { tasks, local, close } = await session();
  try {
    const started = await tasks.callTool(call);
    assert.equal(started.kind, "task");
    const { taskId, status, ttlMs } = started.task;
    assert.equal(status, "working");
    if (import.meta.main) console.log({ taskId, status, ttlMs });
    const done = await tasks.waitFor(taskId, {
      signal: AbortSignal.timeout(15_000),
      onUpdate(task) {
        // Only the test provider needs this gate. No worker can finish before this poll.
        if (task.status === "working") local.release();
      },
    });
    assert.equal(done.taskId, taskId);
    assert.equal(done.status, "completed");
    assert.equal(local.posts, 1);
    assert.equal(local.key, taskId);
    if (done.result.isError) throw new Error("Stock check failed");
    const result = done.result.structuredContent;
    assert.deepEqual(result, { runId: local.id, stock: 320, months: 100_000, shortages: 26_805 });
    if (import.meta.main) console.log({ taskId, status: done.status, result });
    return done;
  } finally {
    await close();
  }
}

if (import.meta.main) await demo();
