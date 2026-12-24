// Run after the demo finishes. This never submits to the real queue or starts a worker.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Command, INTERRUPT } from "@langchain/langgraph";
import * as jobs from "./first-job/client.mjs";
import { reportGraph } from "./report.mjs";

const id = "latency-1";
const record = new URL(`./${id}.input.json`, import.meta.url);
assert.ok(existsSync(record), "Finish the demo first");
const input = readFileSync(record);
const saved = await jobs.readJobStatusChecked(id, input);
assert.ok(saved.ok && saved.receipt.status === "succeeded", "Finish the demo first");

// Start a new thread at the given step, then answer each pause in turn.
let threads = 0;
async function run(graph, step, ...answers) {
  const config = { configurable: { thread_id: `check-${++threads}` } };
  let state = await graph.invoke({ step }, config);
  for (const answer of answers) {
    const { step: _, ...request } = state[INTERRUPT][0].value;
    state = await graph.invoke(new Command({ resume: { ...request, ...answer } }), config);
  }
  return state;
}
const approve = { action: "approve" };
const check = { action: "check" };

// Real queue: recover on a fresh thread from the recorded bytes, without a submit.
let reads = 0;
const readOnly = {
  requestJobChecked() { assert.fail("Recovery must not submit"); },
  readJobStatusChecked: jobs.readJobStatusChecked,
  readJobResult(receipt) {
    assert.deepEqual(receipt, saved.receipt);
    reads++;
    return jobs.readJobResult(receipt);
  },
};
// Even equivalent JSON with different bytes cannot claim the old result.
const changed = Buffer.concat([input, Buffer.from("\n")]);
assert.equal((await run(reportGraph(readOnly, id, changed), "uncertain", check)).step, "conflict");
assert.equal(reads, 0);
const recovered = await run(reportGraph(readOnly, id, input), "uncertain", check);
assert.equal(recovered.step, "succeeded");
assert.equal(recovered.result.p95Ms, 260);
assert.equal(reads, 1);

// Scripted replies: cover failures without damaging the real queue.
function scripted(submitReply, checkReplies = []) {
  const calls = { submits: 0, checks: 0, reads: 0 };
  const replies = [...checkReplies];
  const original = (gotId, bytes) => {
    assert.equal(gotId, id);
    assert.ok(input.equals(bytes), "Every call must use the original bytes");
  };
  const source = Buffer.from(input);
  const graph = reportGraph({
    async requestJobChecked(gotId, bytes) {
      original(gotId, bytes);
      calls.submits++;
      return submitReply;
    },
    async readJobStatusChecked(gotId, bytes) {
      original(gotId, bytes);
      calls.checks++;
      return replies.shift();
    },
    async readJobResult() {
      calls.reads++;
      return { ok: true, value: "report" };
    },
  }, id, source);
  source.fill(0); // The graph must keep its own copy.
  return { graph, calls };
}

const unknown = { ok: false, outcome: "unknown" };
const conflict = { ok: false, outcome: "conflict" };
const pending = { ok: true, receipt: { id, status: "pending" } };
const otherJob = { ok: true, receipt: { ...saved.receipt, id: "other-1" } };
const otherInput = { action: "approve", inputSha256: "0".repeat(64) };

// name, submit reply, check replies, answers, final step, [submits, checks, reads]
const cases = [
  ["approval refused", pending, [], [{ action: "no" }], "stopped", [0, 0, 0]],
  ["approval for other input", pending, [], [otherInput], "stopped", [0, 0, 0]],
  ["conflict after lost reply", unknown, [conflict], [approve, check], "conflict", [1, 1, 0]],
  ["conflict after pending", pending, [pending, conflict], [approve, check, check], "conflict", [1, 2, 0]],
  ["queue missing after lost reply", unknown, [unknown], [approve, check], "unavailable", [1, 1, 0]],
  ["queue missing after pending", pending, [unknown], [approve, check], "unavailable", [1, 1, 0]],
  ["receipt for another job", unknown, [otherJob], [approve, check], "mismatch", [1, 1, 0]],
  ["lost reply, then finished", unknown, [pending, saved], [approve, check, check], "succeeded", [1, 2, 1]],
];
for (const [name, submitReply, checkReplies, answers, step, counts] of cases) {
  const { graph, calls } = scripted(submitReply, checkReplies);
  assert.equal((await run(graph, "approve", ...answers)).step, step, name);
  assert.deepEqual(Object.values(calls), counts, name);
}

// Approving the same graph again on another thread cannot submit twice.
const once = scripted(unknown);
await run(once.graph, "approve", approve);
const again = await run(once.graph, "approve", approve);
assert.equal(again[INTERRUPT][0].value.step, "uncertain");
assert.equal(once.calls.submits, 1);

console.log(`Recovered ${id} without a submit. Rejected changed bytes. Passed ${cases.length} scripted cases with at most one submit each.`);
