// Run after the signed tool install. All requests and receipt IDs are local.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { PermanentError } from "@primitivesystems/sdk";
import job from "../jobs/price-audit.ts";
import { currencies, preparePriceJob } from "../jobs/lib/price-audit.ts";

const plan = JSON.parse(
  execFileSync(
    "./node_modules/.bin/primitivectl",
    ["validate", "jobs/price-audit.ts", "--json"],
    { encoding: "utf8", timeout: 30000 },
  ),
);
const spec = JSON.parse(
  readFileSync(new URL("../jobs/price-audit.json", import.meta.url), "utf8"),
);
assert.equal(plan.mode, "offline");
assert.equal(plan.status, "preview");
assert.equal(plan.maxCreditMicroUsd, 18000);
assert.deepEqual(spec.inputSchema.properties.currency.enum, currencies);
for (const key of ["name", "timeoutSeconds", "maxAttempts"]) {
  assert.equal(job[key], spec[key]);
  assert.equal(plan[key], spec[key]);
}
const source = {
  catalog: "sku,price_cents,note\nA,1299,private\nB,1099,private\n",
  feed: "sku,price,description\nB,10.99 USD,private\nA,14.50 USD,private\n",
  currency: "USD",
};
const { inputJson, job: size } = preparePriceJob(source);
assert(inputJson && size.fits);
assert.doesNotMatch(inputJson, /private|note|description/);
const input = job.input.parse(JSON.parse(inputJson));
const committed = new Set();
let staged = 0;
const run = async (data, attempt) =>
  job.run(data, {
    attempt,
    signal: new AbortController().signal,
    progress: async (percent) => assert.equal(percent, 80),
    artifacts: {
      put: async (name, body, type) => {
        assert.equal(name, "feed-audit.csv");
        assert.equal(type, "text/csv");
        assert.equal(body, "sku,expected_cents,actual_cents\nA,1299,1450\n");
        staged++;
        const id = "file-" + attempt;
        return { id };
      },
      commit: async (id) => {
        assert.equal(id, "file-" + attempt);
        const prior = committed.has("receipt");
        committed.add("receipt");
        if (attempt === 1) throw Error("Simulated interruption after commit");
        return { id: "receipt", committed: !prior };
      },
    },
  });
await assert.rejects(run(input, 1), /Simulated interruption/);
assert.deepEqual(await run(input, 2), {
  currency: "USD",
  compared: 2,
  changed: 1,
  artifactId: "file-2",
  receipt: "receipt",
});
for (const feed of [
  "sku,price\nA,1",
  "sku,price\nA,2\nA,3\nB,2",
  "sku,price\nA,1 EUR\nB,3",
  "not csv",
  "A".repeat(262144),
]) {
  await assert.rejects(run({ ...input, feed }, 1), PermanentError);
}
assert.equal(staged, 2);
assert.equal(committed.size, 1);
assert.throws(() => job.input.parse({ ...input, secret: "ignored" }));
console.log(
  "Price job validated offline. Two local attempts, one receipt, no file for incomplete comparisons.",
);
