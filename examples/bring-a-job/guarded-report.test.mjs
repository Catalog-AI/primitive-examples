import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("a changed budget rule leaves the request pending until the helper is restored", t => {
  const cwd = mkdtempSync(join(tmpdir(), "budget check "));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const source = path => fileURLToPath(new URL(path, import.meta.url));
  const input = readFileSync(source("../own-function/sample.json"));
  const helper = join(cwd, "report.ts");
  const original = readFileSync(source("../own-function/src/report.ts"), "utf8");
  writeFileSync(helper, original);
  writeFileSync(join(cwd, "package.json"), '{"type":"module"}');
  copyFileSync(source("guarded-report.mts.template"), join(cwd, "guarded-report.mts"));

  function run(args, stdin, exit = 0) {
    const child = spawnSync(process.execPath, args, { cwd, input: stdin, env: {}, timeout: 10_000, encoding: "utf8" });
    assert.ifError(child.error);
    assert.equal(child.status, exit, child.stderr);
    return (exit === 0 ? child.stdout : child.stderr).trim();
  }
  const worker = "first-job-budget/worker.mjs";
  const confirm = () => JSON.parse(run([worker, "confirm", "report-1"], input));
  const pick = [worker, "work-next", "--id", "report-1"];
  const pending = { id: "report-1", status: "pending" };
  run([source("../first-worker.mjs"), "--init", "--from", "./guarded-report.mts#guardedReport", "--name", "budget"]);
  assert.equal(run(["guarded-report.mts"]), "Budget check passed.");
  assert.deepEqual(JSON.parse(run([worker, "request", "report-1"], input)), pending);

  // A duration equal to the budget would now be counted as over budget.
  writeFileSync(helper, original.replace("ms > budgetMs", "ms >= budgetMs"));
  assert.deepEqual(JSON.parse(run([worker, "check-module"])), { status: "loaded" });
  assert.deepEqual(confirm(), pending);
  assert.match(run(["guarded-report.mts"], undefined, 1), /Budget check failed/);
  run(pick, undefined, 1);
  assert.deepEqual(confirm(), pending);

  writeFileSync(helper, original);
  assert.equal(JSON.parse(run(pick)).status, "succeeded");
  assert.deepEqual(JSON.parse(run([worker, "result", "report-1"])), {
    region: "São Paulo", requests: 20, p95Ms: 260, overBudget: 2,
  });
});
