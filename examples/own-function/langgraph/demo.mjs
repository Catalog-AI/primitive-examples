import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { Command, INTERRUPT } from "@langchain/langgraph";
import { requestJobChecked as save, readJobStatus, readJobResult } from "./first-job/client.mjs";
import { reportGraph } from "./report.mjs";

const id = "latency-1";
const config = { configurable: { thread_id: "demo-report" } };
const input = readFileSync(new URL("./sample.json", import.meta.url));

// Lose only the first successful save reply. The queue still has the request.
let dropReply = true;
const graph = reportGraph({
  async requestJobChecked(id, bytes) {
    const reply = await save(id, bytes);
    if (dropReply && reply.ok) {
      dropReply = false;
      return { ok: false, outcome: "unknown" };
    }
    return reply;
  },
  readJobStatus,
  readJobResult,
}, id, input);

const prompts = {
  approve: `Type approve to save and allow one local report for ${id}: `,
  retry: "Save unconfirmed. Type retry to repeat the same ID and bytes: ",
  check: `Pending. In a second terminal in this directory, run:
node first-job/worker.mjs work-next --id ${id}
After it finishes, type check: `,
};

const terminal = createInterface({ input: process.stdin, output: process.stdout });
try {
  let state = await graph.invoke({ step: "approve" }, config);
  while (state[INTERRUPT]?.length) {
    const { step } = state[INTERRUPT][0].value;
    const answer = await terminal.question(prompts[step]);
    if (step === "check") prompts.check = "Still pending. Wait for the same worker, then type check: ";
    state = await graph.invoke(new Command({ resume: answer }), config);
  }
  if (state.step === "succeeded") console.log({ id, result: state.result });
  else console.log("Stopped:", state.step);
} finally {
  terminal.close();
}
