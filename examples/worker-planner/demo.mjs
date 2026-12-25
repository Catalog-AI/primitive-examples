// Compare the same four jobs through the local server, without starting a model.
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { join } from "node:path";

const client = new Client({ name: "worker-count-example", version: "1.0.0" });
const jobs = [
  { arrivalMs: 0, runMs: 4000 },
  { arrivalMs: 0, runMs: 4000 },
  { arrivalMs: 1000, runMs: 2000 },
  { arrivalMs: 9000, runMs: 1000 },
];

try {
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [join(import.meta.dirname, "dist/server.mjs")],
  }));
  for (const deadlineMs of [5000, 4000, 3999]) {
    const result = await client.callTool({
      name: "compare_worker_counts",
      arguments: { source: "timings", deadlineMs, maxWorkers: 3, jobs },
    });
    if (result.isError) throw new Error("Could not compare worker counts.");
    console.log(result.content[0].text + "\n");
  }
} finally {
  await client.close();
}
