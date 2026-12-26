import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import {
  registerAppResource, registerAppTool, RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { choose, describePlacement } from "./placement.mjs";
import { describe, plan } from "./plan.mjs";
import { placementInput, placementResult } from "./placement-schema.mjs";
import { sizingInput, sizingResult } from "./schemas.mjs";

const resourceUri = "ui://primitive-worker-planner/comparison.html";
const html = readFileSync(new URL("./comparison.html", import.meta.url), "utf8");
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

serveStdio(() => {
  const server = new McpServer({ name: "primitive-worker-planner", version: "1.1.0" });

  registerAppTool(server, "compare_worker_counts", {
    title: "Compare background worker counts",
    description: "Estimate how many equal-speed workers can meet a deadline for a FIFO queue. " +
      "Use example for six synthetic jobs, or timings for up to 128 arrival and run times. " +
      "No task runs. Excludes startup, retries and contention.",
    inputSchema: sizingInput,
    outputSchema: sizingResult,
    annotations,
    _meta: { ui: { resourceUri } },
  }, async input => {
    try {
      const result = plan(input);
      return { content: [{ type: "text", text: describe(result) }], structuredContent: result };
    } catch {
      return {
        isError: true,
        content: [{ type: "text", text: "Use example without jobs, or timings with jobs in arrival order." }],
      };
    }
  });

  server.registerTool("choose_worker_placement", {
    title: "Choose where a background job runs",
    description: "Suggest where a job could run, using only the declared facts. " +
      "Ask about missing facts. Use unknown for uncertain size or sensitivity. " +
      "Runs locally. It starts no jobs and sends no data. " +
      "The result offers a comparison only. Any action requires separate approval.",
    inputSchema: placementInput,
    outputSchema: placementResult,
    annotations,
  }, async input => {
    const result = choose(input);
    return { content: [{ type: "text", text: describePlacement(result) }], structuredContent: result };
  });

  registerAppResource(server, "Worker comparison", resourceUri, {
    description: "Inspect the wait, finish time and missed deadlines for each worker count.",
  }, async () => ({
    contents: [{
      uri: resourceUri,
      mimeType: RESOURCE_MIME_TYPE,
      text: html,
      _meta: { ui: { csp: { connectDomains: [], resourceDomains: [] } } },
    }],
  }));
  return server;
});
