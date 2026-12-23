import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import { readJobResult, readJobStatus, requestJob } from "./first-job/client.mjs";
import { report } from "./risk.ts";

// One approved request in a private queue. Retries always use these exact bytes.
const stock = 320;
const id = "stock-320";
const bytes = Buffer.from(JSON.stringify({ stock }));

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
      const saved = await requestJob(id, bytes);
      return saved.ok
        ? reply(saved.receipt)
        : unavailable("Save unconfirmed. Check the local queue and repeat request_stock_report unchanged.");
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
      const saved = await readJobStatus(id);
      if (!saved.ok) return unavailable("Could not confirm the local receipt.");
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
