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
