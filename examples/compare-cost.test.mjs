import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { model } from "./compare-cost.mjs";

test("the inline example runs with no script argument or extra output", () => {
  const source = `
    import { model } from "./examples/compare-cost.mjs";
    const quote = model({runs:20,seconds:90,retries:2,retrySeconds:10,pullSeconds:12});
    console.log(JSON.stringify(quote));
  `;
  const output = execFileSync(process.execPath, ["--input-type=module", "-e", source], {
    cwd: new URL("../", import.meta.url),
    env: {},
    encoding: "utf8",
    timeout: 10000,
  });
  const result = JSON.parse(output);
  assert.equal(result.attempts, 22);
  assert.equal(result.executingSeconds, 1820);
  assert.equal(result.primitive.billedSeconds, 1920);
  assert.equal(result.primitive.computeUSD, 0.192);
});

test("the 24-hour capacity bound uses elapsed work before billing minimums", () => {
  const result = model();
  assert.equal(result.executingSeconds, 50 * 3600 + 10 * 60);
  assert.equal(result.primitive.billedSeconds, 181800);
  assert.equal(Math.ceil(result.executingSeconds / (24 * 3600)), 3);
});

test("a recovered run holds against its timeout, independent of elapsed time", () => {
  const job = { runs: 1, seconds: 90, retries: 1, retrySeconds: 1500 };
  assert.throws(() => model(job), /timeoutSeconds/);
  const quote = model({ ...job, timeoutSeconds: 1800 });
  assert.equal(quote.primitive.holdSecondsPerTwoAttemptRun, 3720);
  assert.equal(quote.primitive.holdUSDPerTwoAttemptRun, 0.372);
  assert.equal(quote.primitive.billedSeconds, 1590);
  assert.equal(quote.primitive.computeUSD, 0.159);
  assert.equal(model().primitive.holdSecondsPerTwoAttemptRun, 1320);
  assert.equal(model({ seconds: 90 }).primitive.holdSecondsPerTwoAttemptRun, 1320);
});

test("elapsed launch bounds agree with estimate_job", () => {
  const job = { runs: 1, seconds: 60, retries: 1, timeoutSeconds: 90 };
  assert.equal(model({ ...job, retrySeconds: 150 }).primitive.billedSeconds, 210);
  assert.throws(() => model({ ...job, retrySeconds: 151 }), /timeoutSeconds/);
  assert.throws(() => model({ ...job, seconds: 151 }), /timeoutSeconds/);
  assert.throws(() => model({ ...job, timeoutSeconds: 3601 }), /timeout/);
  const max = model({ ...job, timeoutSeconds: 3600, seconds: 3660, retrySeconds: 3660 });
  assert.equal(max.primitive.billedSeconds, max.primitive.holdSecondsPerTwoAttemptRun);
  assert.throws(() => model({ ...job, timeoutSeconds: 3600, seconds: 3661 }));
});
