import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  renameSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

const plugin = join(import.meta.dirname, "primitive-first-worker");
const skill = "skills/try-first-worker";
const guide = readFileSync(join(plugin, skill, "SKILL.md"), "utf8");
const commands = [...guide.matchAll(/^```sh\n([\s\S]*?)\n```$/gm)].map(match => match[1]);
assert.equal(commands.length, 6);
const [init, remember, save, check, pickup, result] = commands;

test("the workspace plugin contains only the manual trial and its folder check", () => {
  const files = readdirSync(plugin, { recursive: true, withFileTypes: true });
  assert.ok(files.every(file => file.isFile() || file.isDirectory()));
  assert.deepEqual(files.filter(file => file.isFile()).map(file =>
    join(file.parentPath, file.name).slice(plugin.length + 1)).sort(), [
    "LICENSE", "README.md", "assets/logo.svg", "plugin.json",
    skill + "/SKILL.md", skill + "/scripts/check-folder.mjs",
  ]);
  const manifest = JSON.parse(readFileSync(join(plugin, "plugin.json"), "utf8"));
  assert.equal(manifest.name, "primitive-first-worker");
  assert.equal(manifest.logo, "assets/logo.svg");
  assert.ok(manifest.suggestedPrompts.length > 0 && manifest.suggestedPrompts.length <= 3);
  assert.ok(manifest.suggestedPrompts.every(prompt => prompt.startsWith("/try-first-worker ")));
  assert.match(guide, /^---\nname: try-first-worker\ndescription: [^\n]{1,1024}\ndisable-model-invocation: true\n---\n/);
});

function trial(t, name) {
  const cwd = mkdtempSync(join(tmpdir(), name + " "));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const copy = join(cwd, ".agents/plugins/primitive-first-worker");
  cpSync(plugin, copy, { recursive: true, errorOnExist: true, force: false });
  const env = {
    PATH: dirname(process.execPath),
    guard: join(copy, skill, "scripts/check-folder.mjs"),
    cli: join(import.meta.dirname, "../first-worker.mjs"),
  };

  // Each block gets a fresh shell. No state carries over except the code
  // explicitly supplied by the caller and the files in the chosen workspace.
  function run(script, code = "", expectFailure = false) {
    const child = spawnSync("/bin/bash", ["--noprofile", "--norc", "-c", script], {
      cwd, env: { ...env, code }, encoding: "utf8", timeout: 10000,
    });
    assert.ifError(child.error);
    assert.equal(child.signal, null);
    if (expectFailure) {
      assert.notEqual(child.status, 0);
      assert.equal(child.stdout, "");
      return child.stderr;
    }
    assert.equal(child.status, 0, child.stderr);
    return child.stdout.trim();
  }

  run(init);
  const code = run(remember);
  assert.match(code, /^[a-f0-9]{64}$/);
  const job = join(cwd, "invoice-worker/first-job");
  const queue = join(job, "requests.sqlite");
  return {
    code, job, queue,
    ok: command => run(command, code).split("\n").map(line => JSON.parse(line)),
    fail: (command, other = code) => run(command, other, true),
  };
}

const pending = { id: "demo-1", status: "pending" };

test("a second folder with the same job ID and bytes cannot check or finish the original", t => {
  const a = trial(t, "parent");
  const b = trial(t, "worktree");
  assert.notEqual(a.code, b.code);
  assert.match(b.fail(save, a.code), /Different folder/);
  assert.equal(existsSync(b.queue), false);
  assert.deepEqual(a.ok(save), [pending]);
  assert.deepEqual(b.ok(save), [pending]);
  assert.match(a.fail(remember), /already exists/);
  assert.match(a.fail(save), /already exists/);
  const before = readFileSync(b.queue);
  for (const command of [check, pickup, result]) {
    assert.match(b.fail(command, a.code), /Different folder/);
  }
  assert.deepEqual(a.ok(check), [pending]);
  assert.equal(a.ok(pickup)[0].status, "succeeded");
  assert.equal(a.ok(check)[0].status, "succeeded");
  assert.deepEqual(a.ok(result), [{ count: 3, total: 250 }, { pending: 0, completed: 1 }]);
  assert.deepEqual(b.ok(check), [pending]);
  assert.deepEqual(readFileSync(b.queue), before);
});

test("missing queue, malformed code, SQLite side file, links and changed source stop the command", t => {
  const app = trial(t, "trial");
  assert.match(app.fail(check), /regular saved queue file/);
  assert.match(app.fail(pickup), /regular saved queue file/);
  assert.match(app.fail(save, "x"), /original folder code/);
  assert.equal(existsSync(app.queue), false);
  writeFileSync(app.queue + "-journal", "");
  assert.match(app.fail(save), /side files/);
  rmSync(app.queue + "-journal");
  app.ok(save);
  const backup = app.queue + ".hold";
  renameSync(app.queue, backup);
  symlinkSync(backup, app.queue);
  assert.match(app.fail(check), /regular saved queue file/);
  rmSync(app.queue);
  renameSync(backup, app.queue);
  mkdirSync(join(app.job, "state"));
  assert.match(app.fail(check), /separate state/);
  rmSync(join(app.job, "state"), { recursive: true });
  appendFileSync(join(app.job, "worker.mjs"), "\nthrow Error('changed')\n");
  assert.match(app.fail(pickup), /changed files/);
  appendFileSync(join(app.job, "../sample.json"), "\n");
  assert.match(app.fail(check), /original sample/);
});

test("a folder code cannot identify a replacement database at the same location", t => {
  const app = trial(t, "same location");
  assert.deepEqual(app.ok(save), [pending]);
  // Simulate an unrelated run on the same disk in this disposable fixture
  // only. All worker processes have exited. Keep the first database intact.
  renameSync(app.queue, app.queue + ".previous");
  assert.deepEqual(app.ok(save), [pending]);
  assert.equal(app.ok(pickup)[0].status, "succeeded");
  assert.equal(app.ok(check)[0].status, "succeeded");
  renameSync(app.queue, app.queue + ".other");
  renameSync(app.queue + ".previous", app.queue);
  assert.deepEqual(app.ok(check), [pending]);
});
