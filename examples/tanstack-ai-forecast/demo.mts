// Run from forecast-worker, next to this file. Synthetic data only.
//
//   node ../demo.mts save            denied: the app has no approval
//   node ../demo.mts save --approve  simulates app approval, then saves once
//   node ../demo.mts status          GET only
//
// The adapter scripts a tool call. TanStack AI handles the actual approval pause.
import { chat, chatParamsFromRequestBody } from "@tanstack/ai";
import { fakeText } from "@tanstack/ai/testing";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createForecastTools, forecastOutput } from "./tools.mts";

const account = "demo-shop";
const revision = "sample-1";
const record = {
  owner: account,
  revision,
  key: "route-demo-1",
  input: Buffer.from('{ "seed": 2026, "stock": 350, "trials": 10000 }\n'),
};

// Stands in for your database.
function findForecast(owner: string, wantedRevision: string) {
  return owner === record.owner && wantedRevision === record.revision ? record : null;
}

async function main() {
  const command = process.argv.slice(2).join(" ");
  if (!["save", "save --approve", "status"].includes(command)) {
    throw new Error("Use save, save --approve or status.");
  }
  if (
    process.cwd() !== join(import.meta.dirname, "forecast-worker") ||
    !readFileSync("./sample.json").equals(record.input)
  ) {
    throw new Error("Run inside the original forecast-worker with the unchanged sample.json.");
  }

  // The adapter can ask for a save. Only the app can grant it.
  const makeTools = () => createForecastTools(async () => {
    const found = findForecast(account, revision);
    return found && {
      owner: found.owner,
      key: found.key,
      input: found.input,
      saveApproved: command === "save --approve",
    };
  });

  const checking = command === "status";
  const first = makeTools();
  const tool = checking ? first.status : first.save;
  const adapter = fakeText();
  adapter.setResponses([
    { toolCalls: [{ name: tool.name, input: {}, id: "forecast-call" }] },
    { text: "Done" },
  ]);
  const threadId = "demo-thread";
  const runId = "demo-run";
  let events = await Array.fromAsync(chat({
    adapter, threadId, runId,
    tools: [tool],
    messages: [{ role: "user", content: checking ? "Check the forecast" : "Save the forecast" }],
  }));

  if (!checking) {
    const snapshot = events.find(event => event.type === "MESSAGES_SNAPSHOT");
    const end = events.find(event => event.type === "RUN_FINISHED");
    if (!snapshot || end?.outcome?.type !== "interrupt") throw new Error("Expected approval.");
    const [pending] = end.outcome.interrupts;
    if (end.outcome.interrupts.length !== 1 || pending?.toolCallId !== "forecast-call") {
      throw new Error("Unexpected approval request.");
    }
    // Simulate the chat confirmation on a fresh request. No real user data or model.
    // The app still rejects a save without its own stored approval.
    const approval = await chatParamsFromRequestBody({
      threadId, runId: "demo-resume", parentRunId: runId,
      messages: snapshot.messages, tools: [], context: [], state: {},
      resume: [{ interruptId: pending.id, status: "resolved", payload: { approved: true } }],
    });
    events = await Array.fromAsync(chat({
      adapter, threadId, runId: approval.runId, parentRunId: runId,
      messages: approval.messages,
      tools: [makeTools().save],
      ...(approval.resume && { resume: approval.resume }),
    }));
  }

  const result = events.find(event => event.type === "TOOL_CALL_RESULT");
  if (result?.toolCallId !== "forecast-call" || typeof result.content !== "string") {
    throw new Error("No tool result. Check the saved forecast before trying again.");
  }
  const output = forecastOutput.parse(JSON.parse(result.content));
  console.log(JSON.stringify(output));

  if (output.status === "not_available") {
    console.error("No access or approval. Keep the original files and check the request.");
    process.exitCode = 1;
  } else if (output.status === "unknown") {
    console.error("Stop. Keep forecast-worker and sample.json. Do not save again to check.");
    process.exitCode = 1;
  }
}

main().catch(() => {
  console.error("Check the command, folder and original sample. If a save may have happened, use status.");
  process.exitCode = 1;
});
