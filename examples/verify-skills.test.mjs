import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const verify = fileURLToPath(new URL("verify-skills.mjs", import.meta.url));
const source = new URL("../skills", import.meta.url);
function check(t, ...clients) {
  const project = mkdtempSync(join(tmpdir(), "skill-copies-"));
  t.after(() => rmSync(project, { recursive: true, force: true }));
  for (const dir of [".agents", ".claude"]) cpSync(source, join(project, dir, "skills"), { recursive: true });
  return {
    dir: join(project, ".agents", "skills", "primitive-background-jobs"),
    run: (skill) => spawnSync(process.execPath,
      [verify, "--offline", ...(skill ? ["--gh-installed", project, skill] : ["--installed", project]), ...clients],
      { encoding: "utf8", cwd: project }),
  };
}

test("both project clients can be verified offline", (t) => {
  const result = check(t, "codex", "claude-code").run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.match(/ matches$/gm)?.length, 4);
});
test("accept the pinned GitHub CLI copy only in its own mode, including metadata", (t) => {
  const { dir, run } = check(t, "codex");
  const name = "primitive-background-jobs";
  const file = join(dir, "SKILL.md");
  const [, title, description, , , ...body] = readFileSync(file, "utf8").split("\n");
  const installed = [
    "---", description, "metadata:",
    "    github-path: skills/primitive-background-jobs",
    "    github-ref: 1c8d8c0fa3f0806a2dc78775eea4d6eb149e726a",
    "    github-repo: https://github.com/primitivesystemsdev/examples",
    "    github-tree-sha: 3e12e313270ba0575fa6a0e42980fb30791153e6",
    title, "---", ...body,
  ].join("\n");
  writeFileSync(file, installed);
  const result = run(name);
  assert.equal(result.status, 0, result.stderr);
  assert.match(run().stderr, /changed size/);
  writeFileSync(file, installed.replace("github-ref: 1", "github-ref: 2"));
  assert.match(run(name).stderr, /differs from/);
});
test("reject same-length edits and extra files for the selected clients", (t) => {
  const { dir, run } = check(t, "codex");
  const file = join(dir, "SKILL.md");
  const sourceBytes = readFileSync(file);
  const changed = Buffer.from(sourceBytes);
  changed[0] ^= 1;
  writeFileSync(file, changed);
  assert.match(run().stderr, /differs from/);
  writeFileSync(file, sourceBytes);
  writeFileSync(join(dir, "unreviewed.txt"), "unexpected");
  assert.match(run().stderr, /one regular/);
});
test("reject linked directories and invalid client names", (t) => {
  const { dir, run } = check(t, "codex");
  rmSync(dir, {recursive: true});
  symlinkSync(new URL("../skills/primitive-background-jobs", import.meta.url), dir, "dir");
  assert.match(run().stderr, /copied directories/);
  assert.match(check(t, "unknown").run().stderr, /Use --offline/);
});

test("verify the worker guide separately from the two read-only checklists", (t) => {
  const { dir, run } = check(t, "github-copilot");
  const name = "first-node-csv-worker";
  const file = join(dir, "..", name, "SKILL.md");
  assert.notEqual(run(name).status, 0);
  const pinned = new URL("./fixtures/first-node-csv-worker-1.0.1.txt", import.meta.url);
  const [, title, description, , , ...body] = readFileSync(pinned, "utf8").split("\n");
  const installed = [
    "---", description, "metadata:",
    "    github-path: skills/first-node-csv-worker",
    "    github-ref: fec546c12838c6d315748eb86bcc35762f2ba2db",
    "    github-repo: https://github.com/primitivesystemsdev/examples",
    "    github-tree-sha: cdd892107764604ecbd5835b84d93f368ba1a4f0",
    title, "---", ...body,
  ].join("\n");
  writeFileSync(file, installed);
  const result = run(name);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /github-copilot first-node-csv-worker matches/);
  writeFileSync(file, installed.replace("github-ref: f", "github-ref: e"));
  assert.match(run(name).stderr, /differs from/);
  assert.match(check(t, "github-copilot", "codex").run(name).stderr, /one client per directory/);
});
