import { Annotation, END, MemorySaver, START, StateGraph, interrupt } from "@langchain/langgraph";

const State = Annotation.Root({ step: Annotation(), result: Annotation() });

// One private graph per request. The caller owns the stable ID and original bytes.
export function reportGraph(jobs, id, input) {
  const bytes = Buffer.from(input);

  // Resuming an interrupt restarts this node from the top. Keep writes elsewhere.
  function decide({ step }) {
    const answer = interrupt({ step, id });
    return { step: answer === step ? step : "stopped" };
  }

  async function confirm({ step }) {
    // Only a confirmed save can reach "check". Stay on this same private queue.
    const checking = step === "check";
    const reply = checking
      ? await jobs.readJobStatus(id)
      : await jobs.requestJobChecked(id, bytes);
    if (!reply.ok) {
      if (checking) return { step: "unavailable" };
      return { step: reply.outcome === "unknown" ? "retry" : reply.outcome };
    }
    const { receipt } = reply;
    if (receipt.id !== id) return { step: "mismatch" };
    if (receipt.status === "pending") return { step: "check" };
    if (receipt.status !== "succeeded") return { step: "mismatch" };
    const result = await jobs.readJobResult(receipt);
    return result.ok ? { step: "succeeded", result: result.value } : { step: "unavailable" };
  }

  return new StateGraph(State)
    .addNode("decide", decide)
    .addNode("verify", confirm)
    .addEdge(START, "decide")
    .addConditionalEdges("decide", s => ["approve", "retry", "check"].includes(s.step) ? "verify" : END)
    .addConditionalEdges("verify", s => ["retry", "check"].includes(s.step) ? "decide" : END)
    .compile({ checkpointer: new MemorySaver() });
}
