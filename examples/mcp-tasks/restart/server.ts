import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { McpServer, MissingRequiredClientCapabilityError } from "@modelcontextprotocol/server";
import {
  declaresTasksExtension,
  TasksExtension,
  TASKS_EXTENSION_ID,
  type DetailedTask,
  type TaskStore,
} from "@modelcontextprotocol/server/ext/tasks";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { Jobs } from "@primitivesystemsdev/sdk";
import { z } from "zod";
import job, { report } from "../risk.ts";

// One private local app gives this process a single approved, already submitted run.
// No tool accepts a URL, owner, run ID or credential.
const owner = z.uuid().parse(process.env.DEMO_OWNER);
const runId = z
  .string()
  .regex(/^run_[a-f0-9]{32}$/)
  .parse(process.env.DEMO_RUN);
const origin = z
  .string()
  .regex(/^http:\/\/127\.0\.0\.1:\d+$/)
  .parse(process.env.DEMO_ORIGIN);
const jobs = new Jobs({
  baseUrl: origin,
  apiKey: z.uuid().parse(process.env.DEMO_FIXTURE_KEY),
  retries: 0,
  timeoutMs: 3000,
});
const scope = JSON.stringify([owner, origin, runId, job.name]);
const db = new DatabaseSync("watch.sqlite");
db.exec(`CREATE TABLE IF NOT EXISTS watches (
  id TEXT PRIMARY KEY, scope TEXT NOT NULL, expires INTEGER NOT NULL, snapshot TEXT NOT NULL
)`);
const find = db.prepare("SELECT snapshot FROM watches WHERE id = ? AND scope = ? AND expires > ?");
const settle = db.prepare(`UPDATE watches SET snapshot = ?
  WHERE id = ? AND scope = ? AND expires > ? AND json_extract(snapshot, '$.status') = 'working'`);

function read(id: string, principal?: string): DetailedTask | undefined {
  if (principal !== owner) return;
  const row = find.get(id, scope, Date.now());
  if (row) return JSON.parse(String(row.snapshot));
}

async function observe() {
  const run = await jobs.runs.get(runId);
  if (run.id !== runId || run.job !== job.name) throw new Error("Mismatched receipt");
  if (run.status === "succeeded") {
    const result = report.parse(run.output);
    if (result.stock !== 320) throw new Error("Mismatched stock");
    return {
      content: [{ type: "text", text: JSON.stringify(result) }],
      structuredContent: { runId, ...result },
    };
  }
  if (["queued", "starting", "running", "retry_wait", "cancel_requested"].includes(run.status)) return;
  if (!["failed", "cancelled", "timed_out"].includes(run.status))
    throw new Error("Unknown run status");
  return { content: [{ type: "text", text: "Simulation did not succeed." }], isError: true };
}

const store: TaskStore = {
  async create({ ttlMs, pollIntervalMs, principal }) {
    if (principal !== owner || !ttlMs) throw new Error("Expected a scoped, expiring watch");
    const now = new Date();
    const task = {
      taskId: randomUUID(),
      status: "working" as const,
      ttlMs,
      pollIntervalMs,
      createdAt: now.toISOString(),
      lastUpdatedAt: now.toISOString(),
    };
    db.prepare("INSERT INTO watches VALUES (?, ?, ?, ?)").run(
      task.taskId,
      scope,
      now.getTime() + ttlMs,
      JSON.stringify(task),
    );
    return task;
  },
  async get(id, access) {
    const task = read(id, access?.principal);
    if (task?.status !== "working") return task;
    // A read never submits work. A transport error leaves the watch open.
    const result = await observe();
    if (result) {
      const done = { ...task, status: "completed", lastUpdatedAt: new Date().toISOString(), result };
      settle.run(JSON.stringify(done), id, scope, Date.now());
    }
    // Recheck expiry and cancellation after the asynchronous read.
    return read(id, access?.principal);
  },
  async cancel(id, access) {
    const task = read(id, access?.principal);
    if (task?.status === "working") {
      const stopped = { ...task, status: "cancelled", lastUpdatedAt: new Date().toISOString() };
      settle.run(JSON.stringify(stopped), id, scope, Date.now());
    }
    return !!task;
  },
  async update(id, _responses, access) {
    // A watch never asks for input, so there are no outstanding answers to apply.
    return !!read(id, access?.principal);
  },
};

const tasks = new TasksExtension(store, { principal: () => owner });
serveStdio(
  () => {
    const server = new McpServer({ name: "stock-watch", version: "1.0.0" }, { extensions: [tasks] });
    server.registerTool(
      "watch_stock",
      {
        description: "Follow the current app's approved stock simulation",
        inputSchema: z.strictObject({}),
      },
      (_, ctx) => {
        if (!declaresTasksExtension(ctx))
          throw new MissingRequiredClientCapabilityError({
            requiredCapabilities: { extensions: { [TASKS_EXTENSION_ID]: {} } },
          });
        return tasks.create(ctx, { ttlMs: 60_000, pollIntervalMs: 200 });
      },
    );
    return server;
  },
  { legacy: "reject" },
);
