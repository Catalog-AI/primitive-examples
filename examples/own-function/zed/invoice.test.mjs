import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  realpathSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import test from "node:test";

const cli = join(import.meta.dirname, "../../first-worker.mjs");
const savedActions = ["run-saved", "read-saved"];

function node(args, options) {
  const run = spawnSync(process.execPath, args, { encoding: "utf8", timeout: 60_000, ...options });
  assert.ifError(run.error);
  assert.equal(run.signal, null, run.stderr);
  return run;
}

function succeed(args, options) {
  const { status, stdout, stderr } = node(args, options);
  assert.equal(status, 0, stderr);
  return stdout;
}

function createProject(root, app) {
  const appDir = join(root, "apps", app);
  mkdirSync(appDir, { recursive: true });
  succeed([cli, "--init", "--example"], { cwd: appDir });

  const dir = join(appDir, "invoice-worker");
  const sample = join(dir, "sample.json");
  // Match tasks.json: a relative script, run from the worktree root.
  const task = (action) => [[".zed/invoice.mjs", action], {
    cwd: root,
    env: {
      ...process.env,
      ZED_WORKTREE_ROOT: root,
      ZED_FILE: join(dir, "report.mts"),
      ZED_RELATIVE_DIR: relative(root, dir),
    },
  }];

  return {
    sample,
    files: () => readdirSync(dir, { recursive: true }).sort(),
    run: (action) => succeed(...task(action)),
    refuse(action) {
      const { status, stdout, stderr } = node(...task(action));
      assert.notEqual(status, 0, `${action} should refuse`);
      return stdout + stderr;
    },
    counts() {
      const { pending, completed } = JSON.parse(this.run("summary"));
      return { pending, completed };
    },
    // Bypass the adapter to save an ID it does not own.
    request: (id) => succeed([join(dir, "first-job/worker.mjs"), "request", id], {
      cwd: dir, input: readFileSync(sample),
    }),
  };
}

function createWorktree(t) {
  const temporary = mkdtempSync(join(tmpdir(), "zed invoice-"));
  t.after(() => rmSync(temporary, { recursive: true, force: true }));
  const root = realpathSync(temporary); // The adapter rejects macOS /var aliases.
  mkdirSync(join(root, ".zed"));
  copyFileSync(join(import.meta.dirname, "invoice.mjs"), join(root, ".zed/invoice.mjs"));
  return { web: createProject(root, "web"), docs: createProject(root, "docs") };
}

test("runs only the active folder's job and reads it only for the saved bytes", (t) => {
  const { web, docs } = createWorktree(t);
  const expected = JSON.parse(web.run("preview"));
  // The adapter uses the same job ID in both folders.
  web.run("save");
  docs.run("save");

  web.run("run-saved");
  assert.deepEqual(web.counts(), { pending: 0, completed: 1 });
  assert.deepEqual(docs.counts(), { pending: 1, completed: 0 });
  docs.refuse("read-saved");

  const result = web.run("read-saved").trim();
  assert.deepEqual(JSON.parse(result), expected);

  const original = readFileSync(web.sample);
  appendFileSync(web.sample, "\n"); // Same JSON value, different bytes.
  for (const action of savedActions) {
    assert.ok(!web.refuse(action).includes(result), `${action} printed the saved result`);
  }

  writeFileSync(web.sample, original);
  assert.deepEqual(JSON.parse(web.run("read-saved")), expected);
});

test("refuses a missing or wrong queue without saving or running a job", (t) => {
  const { web, docs } = createWorktree(t);
  docs.run("save"); // The other folder's matching ID must not help.

  const before = web.files();
  assert.ok(!before.some((file) => file.includes(".sqlite")));
  for (const action of savedActions) web.refuse(action);
  assert.deepEqual(web.files(), before);

  web.request("other-invoice");
  for (const action of savedActions) web.refuse(action);
  for (const project of [web, docs]) {
    assert.deepEqual(project.counts(), { pending: 1, completed: 0 });
  }
});
