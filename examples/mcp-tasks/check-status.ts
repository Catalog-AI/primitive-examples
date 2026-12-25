// Run next to the generated forecast-worker directory. This is a local MCP
// client for the example. It starts the status server, checks once and exits.
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { z } from "zod";

const reply = z.strictObject({
  status: z.enum(["pending", "succeeded", "conflict", "unknown"]),
});

async function check() {
  const client = new Client({ name: "job-check", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(import.meta.dirname, "forecast-worker", "status.ts")],
    stderr: "ignore",
  });
  try {
    await client.connect(transport);
    const { tools, nextCursor } = await client.listTools();
    if (nextCursor || tools.length !== 1 || tools[0]?.name !== "check_job" ||
        tools[0].annotations?.readOnlyHint !== true) {
      throw new Error("Unexpected tool list.");
    }
    const result = await client.callTool({ name: "check_job", arguments: {} });
    if (result.isError) throw new Error("Status check failed.");
    return reply.parse(result.structuredContent);
  } finally {
    await client.close();
  }
}

try {
  const value = await check();
  console.log(JSON.stringify(value));
  if (value.status === "unknown" || value.status === "conflict") process.exitCode = 1;
} catch {
  console.error("Could not verify the job. Check the server and files before continuing.");
  process.exitCode = 1;
}
