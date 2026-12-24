import { createHash } from "node:crypto";
import { Annotation, END, MemorySaver, START, StateGraph, interrupt } from "@langchain/langgraph";

const State = Annotation.Root({ step: Annotation(), result: Annotation() });

// One private graph per request. The caller owns the stable ID and original bytes.
export function reportGraph(jobs, id, input) {
  // A private copy, so later changes to the caller's buffer have no effect.
  const bytes = Buffer.from(input);
  const inputSha256 = createHash("sha256").update(bytes).digest("hex");
  let submitted = false;

  // Resuming an interrupt restarts this node from the top. Keep writes elsewhere.
  function decide({ step }) {
    const answer = interrupt({ step, id, inputSha256 });
    const action = step === "approve" ? "approve" : "check";
    const matches = answer?.action === action
      && answer.id === id && answer.inputSha256 === inputSha256;
    return { step: matches ? action : "stopped" };
  }

  // The only write. This graph submits at most once, even if the node runs again.
  async function submit() {
    if (submitted) return { step: "uncertain" };
    submitted = true;
    const reply = await jobs.requestJobChecked(id, bytes);
    if (!reply.ok) return { step: reply.outcome === "unknown" ? "uncertain" : reply.outcome };
    return settle(reply.receipt);
  }

  // Read only. Compare the original ID and bytes every time.
  async function check() {
    const reply = await jobs.readJobStatusChecked(id, bytes);
    if (!reply.ok) return { step: reply.outcome === "conflict" ? "conflict" : "unavailable" };
    return settle(reply.receipt);
  }

  // Call this only with a receipt from a checked reply for these bytes.
  async function settle(receipt) {
    if (receipt.id !== id) return { step: "mismatch" };
    if (receipt.status === "pending") return { step: "pending" };
    if (receipt.status !== "succeeded") return { step: "mismatch" };
    const result = await jobs.readJobResult(receipt);
    return result.ok ? { step: "succeeded", result: result.value } : { step: "unavailable" };
  }

  const waitOrEnd = s => ["uncertain", "pending"].includes(s.step) ? "decide" : END;
  return new StateGraph(State)
    .addNode("decide", decide)
    .addNode("submit", submit)
    .addNode("check", check)
    .addEdge(START, "decide")
    .addConditionalEdges("decide", s => ({ approve: "submit", check: "check" })[s.step] ?? END)
    .addConditionalEdges("submit", waitOrEnd)
    .addConditionalEdges("check", waitOrEnd)
    .compile({ checkpointer: new MemorySaver() });
}
