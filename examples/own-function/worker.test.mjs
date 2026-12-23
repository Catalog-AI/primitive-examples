import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { hash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildReport } from "./src/report.ts";

const sample = readFileSync(new URL("./sample.json", import.meta.url), "utf8");
const output = buildReport(JSON.parse(sample));
const json = JSON.stringify(output);

test("the 19th of 20 sorted durations is the nearest-rank p95", () => {
  assert.deepEqual(output, { region: "São Paulo", requests: 20, p95Ms: 260, overBudget: 2 });
});

test("the registry pins the same report source under its installed filename", () => {
  const manifest = JSON.parse(readFileSync(new URL("./report-job.json", import.meta.url), "utf8"));
  const file = readFileSync(new URL("./src/report.ts", import.meta.url));
  assert.deepEqual(manifest, { spec: "./report.mts#buildReport", sha256: hash("sha256", file) });
});

test("the worker picks up a request after the caller exits and keeps the original result", t => {
  const cwd = mkdtempSync(join(tmpdir(), "own function "));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, "src"));
  const files = ["app.mjs", "src/report.ts"];
  for (const file of files) copyFileSync(new URL(file, import.meta.url), join(cwd, file));

  function run(args, input, exit = 0) {
    const child = spawnSync(process.execPath, args, {
      cwd, input, env: { TEMP: cwd, TMPDIR: cwd }, encoding: "utf8", timeout: 10_000,
    });
    assert.ifError(child.error);
    assert.equal(child.status, exit, child.stderr);
    return child.stdout;
  }

  const cli = fileURLToPath(new URL("../first-worker.mjs", import.meta.url));
  run([cli, "--init", "--from", "./src/report.ts#buildReport"]);
  assert.deepEqual(readdirSync(cwd).sort(), ["app.mjs", "first-job", "src"]);
  assert.deepEqual(readdirSync(join(cwd, "src")), ["report.ts"]);
  for (const file of files) {
    assert.deepEqual(readFileSync(join(cwd, file)), readFileSync(new URL(file, import.meta.url)));
  }

  const id = "sample-1";
  const worker = "first-job/worker.mjs";
  const request = [worker, "request", id];
  const receipt = { id, status: "succeeded", bytes: Buffer.byteLength(json), sha256: hash("sha256", json) };

  assert.deepEqual(JSON.parse(run(request, sample)), { id, status: "pending" });
  assert.deepEqual(JSON.parse(run([worker, "work-next"])), receipt);
  assert.deepEqual(JSON.parse(run([worker, "status", id])), receipt);
  assert.equal(run([worker, "result", id]), json + "\n");
  assert.deepEqual(JSON.parse(run(request, sample)), receipt);
  assert.deepEqual(JSON.parse(run([worker, "work-next"])), { status: "idle" });

  const changed = JSON.stringify({ ...JSON.parse(sample), budgetMs: 300 });
  run(request, changed, 1);
  assert.equal(run([worker, "result", id]), json + "\n");
  assert.equal(run(["app.mjs"], sample), json + "\n");
});
