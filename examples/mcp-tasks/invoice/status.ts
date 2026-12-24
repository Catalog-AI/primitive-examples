import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";

// Use a trusted --init --example beside this file. Never load code from the caller's cwd.
const route = new URL("./invoice-worker/route.mjs", import.meta.url);
const { handleInvoiceRequest } = await import(route.href);

// Only getInvoice. Validate both HTTP status and body before projecting the state.
const pending = z.strictObject({ status: z.literal("pending") });
const succeeded = z.strictObject({
  status: z.literal("succeeded"),
  result: z.strictObject({
    count: z.int().min(1).max(1_000),
    total: z.int().min(0).max(100_000_000_000),
  }),
});

serveStdio(() => {
  const server = new McpServer({ name: "demo-invoice", version: "1.0.0" });
  server.registerTool(
    "read_demo_invoice_status",
    {
      description: "Check the local November demo invoice. Cannot submit or run work.",
      inputSchema: z.strictObject({}),
      outputSchema: z.strictObject({ status: z.enum(["pending", "succeeded"]) }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      try {
        // In-process GET. No network, URL arguments or caller-selected owner.
        const request = new Request("http://demo.invalid/invoices/november");
        const response: Response = await handleInvoiceRequest(request, "demo-owner");
        const schema = response.status === 202 ? pending : response.status === 200 ? succeeded : null;
        if (schema) {
          const { status } = schema.parse(await response.json());
          return {
            content: [{ type: "text" as const, text: JSON.stringify({ status }) }],
            structuredContent: { status },
          };
        }
      } catch {
        // A failed read must not expose the route's response or exception.
      }
      return { isError: true, content: [{ type: "text" as const, text: "Invoice status unknown." }] };
    },
  );
  return server;
});
