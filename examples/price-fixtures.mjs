// Synthetic catalog and fake receipts for offline examples and tests only.
import assert from "node:assert/strict";
import { hash } from "node:crypto";
import job from "../jobs/prepared-prices.mjs";

export function largeCatalog() {
  let catalog = "",
    feed = "sku,price_cents,currency\n";
  for (let i = 1; i <= 50000; i++) {
    const sku = "SKU-" + String(i).padStart(6, "0"),
      p = 1000 + (i % 9000);
    catalog +=
      JSON.stringify({
        id: "gid://shopify/Product/" + i,
        sku,
        price_cents: p,
        currency: "USD",
      }) + "\n";
    feed += sku + "," + (p + (i % 20 ? 0 : 100)) + ",USD\n";
  }
  return { catalog, feed, currency: "USD" };
}

export const receipt = {
  id: "run_A",
  job: job.name,
  versionId: "ver_approved",
  status: "queued",
};

export async function complete(data, retried = true, tag = "") {
  const attempts = [],
    events = [];
  let bytes, file;
  const attempt = async (index, loseReply) => {
    const attemptId = tag + "attempt_" + index;
    attempts.push({ id: attemptId, exitCode: loseReply ? 42 : 0 });
    return job.run(job.input.parse(data), {
      signal: new AbortController().signal,
      progress: async () => {},
      artifacts: {
        async put(name, body, contentType) {
          if (bytes) assert.deepEqual(bytes, Buffer.from(body));
          bytes = Buffer.from(body);
          file = {
            id: tag + "art_" + index,
            name,
            contentType,
            size: bytes.length,
            digest: hash("sha256", bytes),
          };
          return { id: file.id };
        },
        async commit(artifactId) {
          assert.equal(artifactId, file.id);
          const type = events.length ? "suppressed" : "committed";
          events.push({
            type,
            attemptId,
            id: tag + "evt_" + index,
            recordId: tag + "exp_A",
          });
          if (loseReply) throw Error("Lost commit reply");
          return { id: tag + "exp_A" };
        },
      },
    });
  };
  if (retried) await assert.rejects(attempt(1, true), /Lost commit reply/);
  const output = await attempt(attempts.length + 1, false);
  const run = {
    ...receipt,
    id: tag + receipt.id,
    output,
    status: "succeeded",
    attempts,
    artifacts: [file],
  };
  const common = { runId: run.id, attempts };
  const evidence = {
    effect: "artifact.export_committed",
    coverage: "complete",
    missing: [],
  };
  const proof = {
    ...common,
    status: run.status,
    attemptCount: attempts.length,
    artifacts: [file],
    trace: { ...common, ...evidence, schemaVersion: 1, events },
    verification: {
      ...evidence,
      verdict: "one_confirmed",
      observedCount: 1,
      evidence: events.map((e) => e.id),
    },
  };
  return structuredClone({ run, proof: structuredClone(proof), bytes });
}
