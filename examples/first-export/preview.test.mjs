// Run with: node --test preview.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { maxRows, measureThread, previewExport } from "./preview.mjs";
import { buildExport } from "./worker.mjs";

const previewUrl = new URL("./preview.mjs", import.meta.url);
const previewPath = fileURLToPath(previewUrl);
const threeRows =
  "account,month,row,total_cents\nalice,2026-01,0,0\nalice,2026-01,1,17\nalice,2026-01,2,34\n";

// Every child runs in an empty directory, must exit by itself and must leave no files.
function runNode(...args) {
  const cwd = mkdtempSync(join(tmpdir(), "export-preview-"));
  try {
    const child = spawnSync(process.execPath, args, { cwd, encoding: "utf8", timeout: 30_000 });
    assert.equal(child.error, undefined);
    assert.deepEqual(readdirSync(cwd), []);
    return child;
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

// Times only have to be valid. Neither run is expected to be faster.
function checkReport({ direct, thread }, csv, rows) {
  const output = { rows, bytes: Buffer.byteLength(csv), sha256: createHash("sha256").update(csv).digest("hex") };
  const { calculationMs, timerWaitMs, ...directOutput } = direct;
  const { startupMs, calculationMs: threadMs, roundTripMs, timerWaitMs: threadWaitMs, ...threadOutput } = thread;
  assert.deepEqual(directOutput, output);
  assert.deepEqual(threadOutput, output);
  for (const ms of [calculationMs, timerWaitMs, startupMs, threadMs, roundTripMs, threadWaitMs]) {
    assert.ok(Number.isFinite(ms) && ms >= 0, `invalid time: ${ms}`);
  }
}

test("both runs return the known CSV", async () => {
  checkReport(await previewExport(3), threeRows, 3);
});

test("the default is the 100,000 row export from worker.mjs", async () => {
  const { csv, rows } = buildExport("2026-01");
  checkReport(await previewExport(), csv, rows);
});

test("row counts outside the bounds are rejected", async () => {
  for (const rows of [0, -1, 1.5, NaN, Infinity, "3", null, maxRows + 1]) {
    await assert.rejects(previewExport(rows), RangeError);
    await assert.rejects(measureThread("2026-01", rows), RangeError);
  }
});

test("a failed thread run rejects and lets the process exit", () => {
  // The Symbol cannot be sent, leaving a live idle thread that must be stopped.
  // The object can be sent, but buildExport throws when it formats the month.
  const child = runNode("-e", `import(${JSON.stringify(previewUrl.href)}).then(async ({ measureThread }) => {
    for (const month of [Symbol("month"), { toString: null, valueOf: null }]) {
      await measureThread(month, 1).then(() => console.log("resolved"), (error) => console.log(error.name));
    }
  });`);
  assert.equal(child.stdout, "DataCloneError\nTypeError\n");
  assert.equal(child.status, 0);
});

test("importing prints nothing and exits", () => {
  const child = runNode("-e", `import(${JSON.stringify(previewUrl.href)})`);
  assert.equal(child.stdout, "");
  assert.equal(child.status, 0);
});

test("the CLI prints one JSON report and saves nothing", () => {
  const child = runNode(previewPath, "3");
  assert.equal(child.status, 0, child.stderr);
  const report = JSON.parse(child.stdout);
  checkReport(report, threeRows, 3);
  assert.equal(report.node, process.version);
  assert.match(report.note, /cannot recover/);
});

test("the CLI prints help and rejects bad arguments", () => {
  const help = runNode(previewPath, "--help");
  assert.equal(help.status, 0);
  assert.match(help.stdout, /^Usage: node preview\.mjs/);
  for (const args of [["0"], ["-1"], ["1.5"], ["1e3"], [""], ["--rows"], ["3", "4"], [String(maxRows + 1)]]) {
    const child = runNode(previewPath, ...args);
    assert.equal(child.status, 2, args.join(" "));
    assert.equal(child.stdout, "");
    assert.match(child.stderr, /^Unexpected arguments\./m);
  }
});
