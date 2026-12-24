import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { Command, INTERRUPT } from "@langchain/langgraph";
import { requestJobChecked, readJobStatusChecked, readJobResult } from "./first-job/client.mjs";
import { reportGraph } from "./report.mjs";

const id = "latency-1";
const config = { configurable: { thread_id: "demo-report" } };

// This file holds the exact bytes of an attempted save. If it exists, only check.
const record = new URL(`./${id}.input.json`, import.meta.url);
const attempted = existsSync(record);
const input = readFileSync(attempted ? record : new URL("./sample.json", import.meta.url));

const graph = reportGraph({
  async requestJobChecked(id, bytes) {
    try {
      // "wx" fails if another process already recorded an attempt.
      writeFileSync(record, bytes, { flag: "wx", mode: 0o600, flush: true });
    } catch {
      return { ok: false, outcome: "not_started" };
    }
    const reply = await requestJobChecked(id, bytes);
    // Lose the successful reply on purpose. The queue still has the request.
    return reply.ok ? { ok: false, outcome: "unknown" } : reply;
  },
  readJobStatusChecked,
  readJobResult,
}, id, input);

const prompts = {
  approve: `Type approve to save and allow one local report for ${id}: `,
  uncertain: "Save unconfirmed. Type check to look for the same ID and bytes: ",
  pending: `Pending. In a second terminal in this directory, run:
node first-job/worker.mjs work-next --id ${id}
After it finishes, type check: `,
};

const terminal = createInterface({ input: process.stdin, output: process.stdout });
try {
  console.log(attempted ? "Found an earlier attempt. This run will not save." : "New request.");
  let state = await graph.invoke({ step: attempted ? "uncertain" : "approve" }, config);
  while (state[INTERRUPT]?.length) {
    // Send back the ID and digest that were on screen when the person answered.
    const { step, ...request } = state[INTERRUPT][0].value;
    if (step === "approve") console.log("Input SHA-256:", request.inputSha256);
    const action = await terminal.question(prompts[step]);
    if (step === "pending") prompts.pending = "Still pending. Wait for the same worker, then type check: ";
    state = await graph.invoke(new Command({ resume: { action, ...request } }), config);
  }
  if (state.step === "succeeded") console.log({ id, result: state.result });
  else {
    console.log("Stopped:", state.step);
    if (state.step !== "stopped") process.exitCode = 1;
  }
} finally {
  terminal.close();
}
