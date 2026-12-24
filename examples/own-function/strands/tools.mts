import { tool } from "@strands-agents/sdk";
import { z } from "zod";
import { prepareReport } from "./request.mts";

export function reportTools(owner: string, key: string) {
  const request = prepareReport(owner, key);
  const inputSchema = z.strictObject({});
  const check = tool({
    name: "check_latency_report",
    description: "Read this report's status and, when ready, its p95 latency in milliseconds.",
    inputSchema,
    callback: request.check,
  });

  // Only construct the write tool after the host has approved this exact request.
  function submit(approvedId: string) {
    return tool({
      name: "save_latency_report",
      description: "Save the approved latency report for a separate worker.",
      inputSchema,
      callback: request.authorize(approvedId),
    });
  }

  return { id: request.id, check, submit };
}

// Exercise the SDK tools directly, without creating an agent or calling a model.
if (import.meta.main) {
  const report = reportTools("demo-owner", "march");
  const [action, id] = process.argv.slice(2);
  if (action === "review") console.log(report.id);
  else if (id !== report.id) throw new Error("Use the original ID and unchanged files.");
  else if (action === "save" || action === "check") {
    const selected = action === "save" ? report.submit(id) : report.check;
    const result = await selected.invoke({});
    console.log(result);
    if (result.status !== "pending" && result.status !== "succeeded") process.exitCode = 1;
  } else throw new Error("Use review, save ID or check ID.");
}
