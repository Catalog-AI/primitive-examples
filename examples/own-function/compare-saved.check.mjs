// Optional, after installing @primitivesystemsdev/sdk@0.2.2 in this directory.
// Run with node --test compare-saved.check.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { hash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const input = JSON.stringify({ region: "Québec", budgetMs: 10, durationsMs: [8, 9, 10, 14] });
const expected = '{"region":"Québec","requests":4,"p95Ms":14,"overBudget":1}';

/** @param {import("node:test").TestContext} t */
function app(t) {
  const cwd = mkdtempSync(join(tmpdir(), "saved job "));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, "src"));
  for (const name of ["compare-saved.mjs", "src/report.ts", "src/latency.ts", "src/latency.json"]) {
    copyFileSync(join(import.meta.dirname, name), join(cwd, name));
  }

  // Keep the test app separate from the checkout. Use the installed, dependency-free SDK.
  const sdk = dirname(fileURLToPath(import.meta.resolve("@primitivesystemsdev/sdk")));
  const installed = join(cwd, "node_modules/@primitivesystemsdev/sdk");
  mkdirSync(installed, { recursive: true });
  for (const name of ["LICENSE", "package.json", "index.mjs"]) copyFileSync(join(sdk, name), join(installed, name));

  /** @param {string[]} args @param {string} [stdin] @param {RegExp} [failure] */
  function run(args, stdin = "", failure) {
    const child = spawnSync(process.execPath, args, { cwd, input: stdin, env: {}, encoding: "utf8", timeout: 8000 });
    assert.ifError(child.error);
    assert.equal(child.status, failure ? 1 : 0, child.stderr);
    if (failure) {
      assert.equal(child.stdout, "");
      assert.match(child.stderr, failure);
      assert.doesNotMatch(child.stderr, /Québec|private log|durationsMs/);
    } else {
      assert.equal(child.stderr, "");
    }
    return child.stdout;
  }
  run([join(import.meta.dirname, "../first-worker.mjs"), "--init", "--from", "./src/report.ts#buildReport"]);
  return { cwd, run, db: () => readFileSync(join(cwd, "first-job/requests.sqlite")) };
}

const worker = "first-job/worker.mjs";
const compare = ["compare-saved.mjs", "chosen", "latency"];

test("only the selected completed request is compared, with Unicode, exact bytes and another row pending", t => {
  const { run, db } = app(t);
  run([worker, "request", "chosen"], input);
  run(compare, input, /succeeded/);
  run([worker, "work-next"]);
  run([worker, "request", "later"], input);
  const before = db();
  assert.equal(run([worker, "result", "chosen"]), expected + "\n");
  assert.deepEqual(JSON.parse(run(compare, input)), {
    mode: "local", queue: "first-job", matchesSavedResult: true,
    bytes: Buffer.byteLength(expected), sha256: hash("sha256", expected),
  });
  run(compare, input + "\n", /exact saved input/);
  run(["compare-saved.mjs", "absent", "latency"], input, /succeeded/);
  assert.equal(JSON.parse(run([worker, "status", "later"])).status, "pending");
  assert.deepEqual(db(), before);
});

test("a revised queue catches a stale SDK job even when the original report matches", t => {
  const { cwd, run, db } = app(t);
  run([worker, "request", "chosen"], input);
  run([worker, "work-checked", "chosen"], input);

  // A 10 ms sample now counts against the 10 ms budget. Keep the old function intact.
  const report = readFileSync(join(cwd, "src/report.ts"), "utf8");
  writeFileSync(join(cwd, "src/revised.ts"), report.replace("ms > budgetMs", "ms >= budgetMs"));
  run([join(import.meta.dirname, "../first-worker.mjs"), "--init", "--from",
    "./src/revised.ts#buildReport", "--name", "v2", "--separate-state"]);
  const revised = "first-job-v2/worker.mjs";
  run([revised, "prepare-state"]);
  run([revised, "request", "chosen"], input);
  run([revised, "work-checked", "chosen"], input);
  const queues = () => [db(), readFileSync(join(cwd, "first-job-v2/state/requests.sqlite"))];
  const before = queues();

  const selected = [...compare, "--name", "v2"];
  assert.equal(JSON.parse(run(compare, input)).queue, "first-job");
  run(selected, input, /differs.*first-job-v2/);
  run([...compare, "--name", "v3"], input, /first-job-v3/);
  run([...compare, "--name", "../v2"], input, /Usage/);
  run(["compare-saved.mjs", "chosen"], input, /Usage/);

  const sdk = join(cwd, "src/latency.ts");
  writeFileSync(sdk, readFileSync(sdk, "utf8").replace("./report.ts", "./revised.ts"));
  const answer = JSON.stringify({ ...JSON.parse(expected), overBudget: 2 });
  assert.deepEqual(JSON.parse(run(selected, input)), {
    mode: "local", queue: "first-job-v2", matchesSavedResult: true,
    bytes: Buffer.byteLength(answer), sha256: hash("sha256", answer),
  });
  assert.deepEqual(queues(), before);
});

test("the local calculation accepts 1,001 durations but the job manifest caps them at 1,000", t => {
  const { run, db } = app(t);
  const tooMany = JSON.stringify({ ...JSON.parse(input), durationsMs: Array(1001).fill(10) });
  run([worker, "request", "chosen"], tooMany);
  run([worker, "work-next"]);
  const before = db();
  assert.equal(JSON.parse(run([worker, "result", "chosen"])).requests, 1001);
  run(compare, tooMany, /manifest/);
  assert.deepEqual(db(), before);
});

test("entry, parser, effects and result drift fail without printing the input or changing the queue", t => {
  const { run, cwd, db } = app(t);
  run([worker, "request", "chosen"], input);
  run([worker, "work-next"]);
  const before = db();
  const file = join(cwd, "src/latency.ts");
  copyFileSync(file, join(cwd, "src/original.ts"));
  for (const override of [
    "maxAttempts: 1",
    "input: { parse(x) { return { ...x, budgetMs: 20 }; } }",
    "run(x, ctx) { ctx.log('private log'); }",
    "run(x, ctx) { console.log('private log'); return job.run(x, ctx); }",
  ]) {
    writeFileSync(file, `import job from "./original.ts"; export default { ...job, ${override} };`);
    run(compare, input, /SDK import/);
  }
  writeFileSync(file, 'import job from "./original.ts"; export default { ...job, run() { return null; } };');
  run(compare, input, /differs/);
  writeFileSync(join(cwd, "src/report.ts"), "// New calculation\n");
  run(compare, input, /restore/);
  assert.deepEqual(db(), before);
});
