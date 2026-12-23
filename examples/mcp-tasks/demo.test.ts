import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { call, demo, session } from "./demo.ts";
import { fixture } from "./fixture.ts";
import { stockServer } from "./server.ts";

test("a client without Tasks cannot spend the approval", async (t) => {
  const local = await fixture();
  const { handler, store } = stockServer(local.jobs, 320);
  const client = new Client(
    { name: "plain", version: "1.0.0" },
    { versionNegotiation: { mode: { pin: "2026-07-28" } } },
  );
  t.after(async () => {
    store.close();
    await client.close();
    await handler.close();
    await local.close();
  });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://127.0.0.1/mcp"), {
    fetch: (url, init) => handler.fetch(new Request(url, init)),
  }));
  await assert.rejects(client.callTool(call), {
    code: -32021,
    data: { requiredCapabilities: { extensions: { "io.modelcontextprotocol/tasks": {} } } },
  });
  assert.equal(local.posts, 0);
});

test("a working task returns the checked result from its own thread", async () => {
  const done = await demo();
  assert.equal(done.ttlMs, 60_000);
  assert.equal(done.pollIntervalMs, 100);
});

test("one approved input, one submission and no visibility from a second session", async (t) => {
  const { tasks, local, close } = await session();
  t.after(close);
  const other = await session();
  t.after(other.close);
  const denied = await tasks.callTool({ ...call, arguments: { stock: 321 } });
  assert.equal(denied.kind, "result");
  assert.equal(denied.result.isError, true);
  assert.equal(local.posts, 0);
  const started = await tasks.callTool(call);
  assert.equal(started.kind, "task");
  const id = started.task.taskId;
  const repeat = await tasks.callTool(call);
  assert.equal(repeat.kind, "result");
  assert.equal(repeat.result.isError, true);
  await assert.rejects(other.tasks.get(id), { code: -32602 });
  await tasks.cancel(id);
  assert.equal((await tasks.get(id)).status, "cancelled");
  assert.ok(local.posts <= 1);
});

test("an expired task is no longer readable", async (t) => {
  const { tasks, close } = await session(undefined, 100);
  t.after(close);
  const started = await tasks.callTool(call);
  assert.equal(started.kind, "task");
  await sleep(150);
  await assert.rejects(tasks.get(started.task.taskId), { code: -32602 });
});

for (const fault of ["failed", "wrong-id"] as const) {
  test("provider " + fault, async (t) => {
    const { tasks, local, close } = await session(fault);
    t.after(close);
    const started = await tasks.callTool(call);
    assert.equal(started.kind, "task");
    local.release();
    const done = await tasks.waitFor(started.task.taskId, { signal: AbortSignal.timeout(5000) });
    if (fault === "failed") {
      assert.equal(done.status, "completed");
      assert.equal(done.result.isError, true);
    } else {
      assert.equal(done.status, "failed");
      assert.equal(done.error.code, -32603);
    }
    assert.equal(local.posts, 1);
  });
}
