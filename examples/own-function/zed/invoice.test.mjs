import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  realpathSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import test from "node:test";

const cli = join(import.meta.dirname, "../../first-worker.mjs");
const savedActions = ["run-saved", "read-saved"];
const queueActions = ["confirm", ...savedActions];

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
  const task = (action, file = "report.mts") => [[".zed/invoice.mjs", action], {
    cwd: root,
    env: {
      ...process.env,
      ZED_WORKTREE_ROOT: root,
      ZED_FILE: join(dir, file),
      ZED_RELATIVE_DIR: relative(root, dir),
    },
  }];

  return {
    dir,
    sample,
    queue: join(dir, "first-job/requests.sqlite"),
    files: () => readdirSync(dir, { recursive: true }).sort(),
    run: (action) => succeed(...task(action)),
    refuse(action, file) {
      const { status, stdout, stderr } = node(...task(action, file));
      assert.notEqual(status, 0, `${action} should refuse`);
      return stdout + stderr;
    },
    confirm() {
      const { status, stdout, stderr } = node(...task("confirm"));
      assert.equal(status, 0, stderr);
      assert.ok(stderr.includes(`Invoice folder ${dir}`), stderr);
      return JSON.parse(stdout);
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
  for (const action of queueActions) web.refuse(action);
  assert.deepEqual(web.files(), before);

  web.request("other-invoice");
  for (const action of queueActions) web.refuse(action);
  for (const project of [web, docs]) {
    assert.deepEqual(project.counts(), { pending: 1, completed: 0 });
  }
});

test("confirms the active folder's original bytes without changing a queue", (t) => {
  const { web, docs } = createWorktree(t);
  const original = readFileSync(web.sample);
  const pending = { id: "zed-invoice", status: "pending" };
  const conflict = { id: "zed-invoice", status: "conflict" };
  web.run("save");
  appendFileSync(docs.sample, "\n"); // The same ID has different bytes in this app.
  docs.run("save");

  const saved = readFileSync(web.queue);
  assert.deepEqual(web.confirm(), pending);
  assert.deepEqual(docs.confirm(), pending);
  for (const newline of ["\n", "\r\n"]) {
    writeFileSync(web.sample, original + newline);
    assert.deepEqual(web.confirm(), conflict);
    assert.deepEqual(web.counts(), { pending: 1, completed: 0 });
  }
  writeFileSync(web.sample, original);
  assert.deepEqual(web.confirm(), pending);
  assert.deepEqual(readFileSync(web.queue), saved);

  web.run("run-saved");
  assert.equal(web.confirm().status, "succeeded");
  assert.deepEqual(docs.confirm(), pending);
  assert.deepEqual(docs.counts(), { pending: 1, completed: 0 });

  // Older workers take input on stdin and don't support --input-file.
  writeFileSync(join(web.dir, "first-job/worker.mjs"), `import { readFileSync } from "node:fs";
    console.log(JSON.stringify([process.argv.slice(2), readFileSync(0, "utf8")]));`);
  assert.deepEqual(web.confirm(), [["confirm", "zed-invoice"], original.toString()]);
});

test("confirm refuses a wrong file, binding or sample without changing the queue", (t) => {
  const { web } = createWorktree(t);
  web.run("save");
  const original = readFileSync(web.sample);
  const refuse = (message, file) => {
    const before = [web.files(), readFileSync(web.queue)];
    assert.match(web.refuse("confirm", file), message);
    assert.deepEqual([web.files(), readFileSync(web.queue)], before);
  };

  for (const file of ["sample.json", "missing.mts"]) refuse(/Open invoice-worker\/report\.mts/, file);
  const report = join(web.dir, "report.mts");
  renameSync(report, `${report}.saved`);
  refuse(/Check the saved report/);
  renameSync(`${report}.saved`, report);

  const manifest = join(web.dir, "first-job/job.json");
  const job = readFileSync(manifest, "utf8");
  writeFileSync(manifest, JSON.stringify({ ...JSON.parse(job), spec: "./report.mts#other" }));
  refuse(/binding to report\.mts#buildReport/);
  writeFileSync(manifest, job);

  rmSync(web.sample);
  refuse(/Check the saved report, sample/);
  mkdirSync(web.sample);
  refuse(/Use a regular sample\.json/);
  rmSync(web.sample, { recursive: true });
  symlinkSync(report, web.sample);
  refuse(/Use a regular sample\.json/);
  rmSync(web.sample);
  writeFileSync(web.sample, Buffer.alloc(262145, " "));
  refuse(/Use a regular sample\.json/);

  writeFileSync(web.sample, original);
  assert.equal(web.confirm().status, "pending");
  assert.deepEqual(web.counts(), { pending: 1, completed: 0 });
});
