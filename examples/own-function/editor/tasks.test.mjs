// Runs the real editor tasks against freshly generated invoice projects.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const generator = fileURLToPath(new URL("../../first-worker.mjs", import.meta.url));
const { tasks } = JSON.parse(readFileSync(new URL("./tasks.json", import.meta.url), "utf8"));
const env = { PATH: `${dirname(process.execPath)}:/usr/bin:/bin` };
const answer = '{"count":3,"total":250}';
const pickupAndRead = ["primitive-run-saved", "primitive-read-saved"];

const run = (cwd, command, args, input = "") =>
  spawnSync(command, args, { cwd, input, env, encoding: "utf8", timeout: 30_000 });

function ok(result) {
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  return result.stdout.trim();
}

function project(t) {
  const root = mkdtempSync(join(tmpdir(), "editor tasks "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  ok(run(root, process.execPath, [generator, "--init", "--example"]));
  return join(root, "invoice-worker");
}

function runTask(app, label) {
  const matches = tasks.filter((task) => task.label === label);
  assert.equal(matches.length, 1, label);
  const [{ type, command, args, options }] = matches;
  assert.equal(type, "process");
  const expand = (value) => value.replaceAll("${workspaceFolder}", app);
  assert.equal(expand(options.cwd), app);
  return run(app, expand(command), args.map(expand));
}

// Every SQLite file with its bytes, so any write to the queue is visible.
const queue = (app) => readdirSync(app, { recursive: true })
  .filter((name) => name.includes(".sqlite")).sort()
  .map((name) => [name, readFileSync(join(app, name))]);

function refusesBoth(app) {
  const before = queue(app);
  for (const label of pickupAndRead) {
    const result = runTask(app, label);
    assert.ok(result.status > 0, `${label} must refuse: ${result.error?.message ?? result.stdout}`);
    assert.doesNotMatch(result.stdout + result.stderr, /total\D*250/, label);
    assert.deepEqual(queue(app), before, `${label} must not write to the queue`);
  }
}

const supported = ["darwin", "linux"].includes(process.platform);
test("editor tasks run and read only the saved ID with its exact input", { skip: !supported, timeout: 120_000 }, (t) => {
  const app = project(t);
  const sample = join(app, "sample.json");
  const original = readFileSync(sample);
  const changed = Buffer.concat([original, Buffer.from(" ")]);
  const worker = (...args) => ok(run(app, process.execPath, ["first-job/worker.mjs", ...args], original));

  assert.equal(ok(runTask(app, "primitive-preview")), answer);
  assert.deepEqual(queue(app), []);
  worker("request", "older");
  const older = worker("status", "older");
  ok(runTask(app, "primitive-save")); // Discard the reply, as if the editor closed.

  writeFileSync(sample, changed);
  refusesBoth(app);

  writeFileSync(sample, original);
  ok(runTask(app, "primitive-run-saved"));
  assert.equal(worker("status", "older"), older);
  assert.equal(ok(runTask(app, "primitive-read-saved")), answer);

  const completed = queue(app);
  ok(runTask(app, "primitive-run-saved"));
  assert.equal(ok(runTask(app, "primitive-read-saved")), answer);
  assert.deepEqual(queue(app), completed);

  writeFileSync(sample, changed);
  refusesBoth(app);

  const fresh = project(t);
  refusesBoth(fresh);
  assert.deepEqual(queue(fresh), []);
});
