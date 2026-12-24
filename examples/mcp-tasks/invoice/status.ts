import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";

// Use a trusted --init --example beside this file. Never load code from the caller's cwd.
const route = new URL("./invoice-worker/route.mjs", import.meta.url);
const { handleInvoiceRequest } = await import(route.href);

// Only confirmInvoice, for one synthetic invoice. It matches the ID and amounts and saves nothing.
const statusUrl = "/invoices/november";
const invoice = JSON.stringify({ id: "november", cents: [50, 75, 125] });
const confirmed = z.strictObject({
  statusUrl: z.literal(statusUrl),
  status: z.enum(["pending", "succeeded"]),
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
        // In-process, read-only POST. No network and nothing chosen by the caller.
        const request = new Request("http://demo.invalid/invoices/requests/confirm", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: invoice,
        });
        const response: Response = await handleInvoiceRequest(request, "demo-owner");
        if (response.status === 200 && response.headers.get("location") === statusUrl) {
          const { status } = confirmed.parse(await response.json());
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
