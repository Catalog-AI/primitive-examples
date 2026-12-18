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
    run: () => spawnSync(process.execPath,
      [verify, "--offline", "--installed", project, ...clients],
      { encoding: "utf8", cwd: project }),
  };
}

test("both project clients can be verified offline", (t) => {
  const result = check(t, "codex", "claude-code").run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.match(/ matches$/gm)?.length, 4);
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
