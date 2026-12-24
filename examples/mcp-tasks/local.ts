import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import { readJobResult, readJobStatusChecked, requestJobChecked } from "./first-job/client.mjs";
import { report } from "./risk.ts";

// One approved request in a private queue. Both tools check this ID against these exact bytes.
const stock = 320;
const id = "stock-320";
const bytes = Buffer.from(JSON.stringify({ stock }));

const failures = {
  conflict: `Conflict: ${id} was saved with different bytes or a different job definition. This call changed nothing. Stop and ask the operator to inspect the local queue.`,
  unknown: `Unknown: could not confirm ${id}. It may already be saved. Do not submit again. Check it with read_stock_report. If it stays unknown, stop and ask the operator to inspect the local queue.`,
  not_started: "The local helper could not start. Stop and ask the operator to check the local setup.",
};

function reply(value: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
    structuredContent: value,
  };
}

function unavailable(text: string) {
  return { isError: true, content: [{ type: "text" as const, text }] };
}

serveStdio(() => {
  const server = new McpServer({ name: "local-stock", version: "1.0.0" });
  server.registerTool(
    "request_stock_report",
    {
      description: "Save the 320-unit stock simulation. Keep the ID for read_stock_report.",
      inputSchema: z.strictObject({}),
      annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      const saved = await requestJobChecked(id, bytes);
      return saved.ok ? reply(saved.receipt) : unavailable(failures[saved.outcome]);
    },
  );
  server.registerTool(
    "read_stock_report",
    {
      description: "Check the saved report without submitting or running it.",
      inputSchema: z.strictObject({ id: z.literal(id) }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const saved = await readJobStatusChecked(id, bytes);
      if (!saved.ok) return unavailable(failures[saved.outcome]);
      if (saved.receipt.status === "pending") return reply(saved.receipt);
      const output = await readJobResult(saved.receipt);
      const checked = report.safeParse(output.ok ? output.value : undefined);
      if (!checked.success || checked.data.stock !== stock) {
        return unavailable("Could not verify the saved stock report.");
      }
      return reply({ ...saved.receipt, report: checked.data });
    },
  );
  return server;
});
