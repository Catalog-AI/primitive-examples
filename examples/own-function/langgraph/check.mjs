// Run after the demo finishes. No worker or model is started here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Command, INTERRUPT } from "@langchain/langgraph";
import * as jobs from "./first-job/client.mjs";
import { reportGraph } from "./report.mjs";

const id = "latency-1";
const input = readFileSync(new URL("./sample.json", import.meta.url));
const saved = await jobs.readJobStatus(id);
assert.ok(saved.ok && saved.receipt.status === "succeeded", "Finish the demo first");

let reads = 0;
const client = {
  requestJobChecked: jobs.requestJobChecked,
  readJobStatus: jobs.readJobStatus,
  readJobResult(receipt) {
    assert.deepEqual(receipt, saved.receipt);
    reads++;
    return jobs.readJobResult(receipt);
  },
};

async function start(bytes, answer) {
  const graph = reportGraph(client, id, bytes);
  const config = { configurable: { thread_id: "fresh-thread" } };
  const pause = await graph.invoke({ step: "approve" }, config);
  assert.deepEqual(pause[INTERRUPT][0].value, { step: "approve", id });
  return graph.invoke(new Command({ resume: answer }), config);
}

assert.equal((await start(input, "no")).step, "stopped");
// Even equivalent JSON with different bytes cannot claim the old result.
const changed = Buffer.concat([input, Buffer.from("\n")]);
assert.equal((await start(changed, "approve")).step, "conflict");
assert.equal(reads, 0);
const recovered = await start(input, "approve");
assert.equal(recovered.step, "succeeded");
assert.equal(recovered.result.p95Ms, 260);
assert.equal(reads, 1);
// Once approved and confirmed, a status check must never submit another job.
let saves = 0;
const missing = reportGraph({
  async requestJobChecked(id) {
    saves++;
    return { ok: true, receipt: { id, status: "pending" } };
  },
  async readJobStatus() { return { ok: false, outcome: "unknown" }; },
}, id, input);
const config = { configurable: { thread_id: "missing" } };
await missing.invoke({ step: "approve" }, config);
const pending = await missing.invoke(new Command({ resume: "approve" }), config);
assert.equal(pending[INTERRUPT][0].value.step, "check");
const stop = await missing.invoke(new Command({ resume: "check" }), config);
assert.equal(stop.step, "unavailable");
assert.equal(saves, 1);
console.log("Rejected changed bytes. Recovered latency-1. Stopped on a missing queue.");
