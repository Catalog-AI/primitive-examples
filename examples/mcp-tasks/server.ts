import {
  createMcpHandler,
  McpServer,
  MissingRequiredClientCapabilityError,
} from "@modelcontextprotocol/server";
import {
  declaresTasksExtension,
  InMemoryTaskStore,
  TasksExtension,
  TASKS_EXTENSION_ID,
  type TaskHandle,
} from "@modelcontextprotocol/server/ext/tasks";
import type { Jobs } from "@primitivesystemsdev/sdk";
import job, { input, report } from "./risk.ts";

async function follow(handle: TaskHandle, jobs: Jobs, stock: number) {
  const { signal, taskId } = handle;
  try {
    signal.throwIfAborted();
    const receipt = await jobs.runs.create(job.name, {
      input: { stock },
      idempotencyKey: taskId,
      signal,
    });
    if (receipt.job !== job.name || !/^run_[a-f0-9]{32}$/.test(receipt.id))
      throw new Error("Invalid receipt");
    await handle.status("Tracking " + receipt.id);
    const run = await jobs.runs.wait(receipt.id, { signal, timeoutMs: 10_000 });
    if (run.id !== receipt.id || run.job !== job.name) throw new Error("Wrong run");
    if (run.status !== "succeeded") {
      await handle.complete({
        isError: true,
        content: [{ type: "text", text: "Stock simulation did not succeed." }],
      });
      return;
    }
    const result = report.parse(run.output);
    if (result.stock !== stock) throw new Error("Wrong stock level");
    await handle.complete({
      content: [{ type: "text", text: `${result.shortages} shortages in ${result.months} months` }],
      structuredContent: { runId: run.id, ...result },
    });
  } catch {
    if (!signal.aborted)
      await handle.fail({ code: -32603, message: "Could not confirm the run. Do not resubmit." });
  }
}

// One session, one explicitly approved stock level, at most one submission.
export function stockServer(jobs: Jobs, approvedStock: number, ttlMs = 60_000) {
  const store = new InMemoryTaskStore();
  const tasks = new TasksExtension(store, { defaultPollIntervalMs: 100 });
  let used = false;
  const handler = createMcpHandler(
    () => {
      const server = new McpServer({ name: "stock", version: "1.0.0" }, { extensions: [tasks] });
      server.registerTool(
        "stock_risk",
        {
          description: "Estimate shortage frequency for an approved stock level",
          inputSchema: input,
        },
        async ({ stock }, ctx) => {
          if (!declaresTasksExtension(ctx))
            throw new MissingRequiredClientCapabilityError({
              requiredCapabilities: { extensions: { [TASKS_EXTENSION_ID]: {} } },
            });
          if (used || stock !== approvedStock)
            return { isError: true, content: [{ type: "text", text: "No matching approval." }] };
          used = true;
          const task = await tasks.create(ctx, { ttlMs });
          void follow(store.handle(task.taskId), jobs, stock);
          return task;
        },
      );
      return server;
    },
    { legacy: "reject" },
  );
  return { handler, store };
}
