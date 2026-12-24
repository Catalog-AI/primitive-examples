// Synthetic records in temporary directories. The command runs as a separate process.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { hash } from "node:crypto";
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const script = join(import.meta.dirname, "check-preview.mjs");
const secret = "UNTRUSTED_TEXT";
const sha = data => hash("sha256", data);

function command(...args) {
  const child = spawnSync(process.execPath, [script, ...args], { env: {}, encoding: "utf8", timeout: 5000 });
  assert.ifError(child.error);
  assert.ok(!(child.stdout + child.stderr).includes(secret), "untrusted text was printed");
  return child;
}

function fails(child, ...patterns) {
  assert.equal(child.status, 1, child.stdout);
  assert.equal(child.stdout, "");
  for (const pattern of patterns) assert.match(child.stderr, pattern);
}

function fixture(t, name = "my-job") {
  const root = mkdtempSync(join(tmpdir(), "preview check "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const stage = join(root, "stage");
  mkdirSync(join(stage, "jobs"), { recursive: true });
  const contents = {
    [`jobs/${name}.ts`]: `throw Error("${secret} entry");\n`,
    [`jobs/${name}.json`]: `{"note":"${secret} \u00e9"}\n`,
    "jobs/calculation.ts": `throw Error("${secret} source");\n`,
  };
  const files = Object.entries(contents).map(([file, text]) => {
    writeFileSync(join(stage, file), text);
    return { file, bytes: Buffer.byteLength(text), digest: sha(text) };
  });
  const build = {
    schemaVersion: 1, status: "preview", mode: "offline", backend: "local-process", name, entry: `jobs/${name}.ts`,
    timeoutSeconds: 30, maxAttempts: 1, bytes: 986, digest: "a".repeat(64), bodyHash: "b".repeat(64), note: secret,
    target: { baseUrl: null, projectId: null, environment: null },
  };
  const original = {
    comparison: {
      name, entrySha256: files[0].digest, manifestSha256: files[1].digest, sourceSha256: files[2].digest,
      inputSha256: sha("input"), resultSha256: sha("result"),
    },
    validate: { ...build, operation: "validate", planId: "plan_1", observedAt: "2026-01-01T00:00:00Z", files },
    preview: { ...build, operation: "deploy", planId: "plan_2", observedAt: "2026-01-02T00:00:00Z", files: structuredClone(files).reverse() },
  };
  const paths = {
    comparison: join(stage, "comparison.json"), validate: join(root, "validate.json"), preview: join(root, "preview.json"),
  };
  const args = [stage, paths.validate, paths.preview];
  function run(edit = () => {}) {
    const records = structuredClone(original);
    edit(records);
    for (const [key, value] of Object.entries(records)) writeFileSync(paths[key], JSON.stringify(value));
    return command(...args);
  }
  return { root, stage, paths, args, files, contents, run };
}

test("matching files and previews pass despite new plan IDs, times and file order", t => {
  for (const name of ["my-job", "a", "a" + "1".repeat(30)]) {
    const child = fixture(t, name).run();
    assert.equal(child.status, 0, child.stderr);
    assert.equal(child.stderr, "");
    assert.ok(child.stdout.includes(`Both offline previews match the 3 staged files for ${name}.`));
    assert.match(child.stdout, /986 bytes/);
    assert.match(child.stdout, /does not approve or start a deployment/);
  }
});

test("changed or invalid record fields fail with a specific correction", t => {
  const { run } = fixture(t);
  for (const [field, value, message] of [
    ["validate.schemaVersion", 2, /VALIDATE_JSON is not offline/],
    ["validate.operation", "deploy", /argument order/],
    ["preview.status", secret, /PREVIEW_JSON is not offline/],
    ["preview.mode", "hosted", /PREVIEW_JSON is not offline/],
    ["preview.backend", "aws", /PREVIEW_JSON is not offline/],
    ["preview.name", secret, /different job/],
    ["validate.entry", secret, /different job/],
    ["validate.timeoutSeconds", 31, /30 seconds and 1 attempt/],
    ["preview.maxAttempts", 2, /30 seconds and 1 attempt/],
    ["preview.bytes", 987, /Bundle size/],
    ["preview.digest", "c".repeat(64), /Bundle hash/],
    ["validate.bodyHash", secret, /Upload body hash/],
    ["validate.files", null, /exactly 3 files/],
    ["preview.files.3", { file: secret }, /exactly 3 files/],
    ["validate.files.0", null, /my-job\.ts does not match VALIDATE_JSON/],
    ["validate.files.1.bytes", 0, /my-job\.json does not match VALIDATE_JSON/],
    ["preview.files.0.digest", secret, /calculation\.ts does not match PREVIEW_JSON/],
    ["preview.files.0.file", "jobs/my-job.ts", /calculation\.ts does not match PREVIEW_JSON/],
    ["comparison.inputSha256", secret, /inputSha256/],
    ["comparison.resultSha256", "A".repeat(64), /resultSha256/],
  ]) {
    const child = run(records => {
      const parts = field.split(".");
      const key = parts.pop();
      parts.reduce((object, part) => object[part], records)[key] = value;
    });
    fails(child, message);
  }
  fails(run(({ validate, preview }) => { validate.bytes = preview.bytes = -1; }), /Bundle size/);
});

test("invalid job names stop before use as a path", t => {
  const { run } = fixture(t);
  for (const name of ["calculation", "", "My-job", "1job", "../job", "job\n", "j\u00f6b", "a".repeat(32), null, ["my-job"]]) {
    fails(run(({ comparison }) => { comparison.name = name; }), /valid job name/);
  }
});

test("same-size changes to each staged file are found, even when the saved records agree", t => {
  const { stage, files, contents, run } = fixture(t);
  for (const [index, key] of ["entrySha256", "manifestSha256", "sourceSha256"].entries()) {
    const { file } = files[index];
    const changed = Buffer.from(contents[file]);
    changed[0] ^= 1;
    writeFileSync(join(stage, file), changed);
    const line = label => new RegExp(`${file} does not match ${label}`);
    fails(run(), line("comparison.json"), line("VALIDATE_JSON"), line("PREVIEW_JSON"));

    const updated = run(({ validate, preview }) => {
      for (const record of [validate, preview]) record.files.find(item => item.file === file).digest = sha(changed);
    });
    fails(updated, line("comparison.json"));
    assert.doesNotMatch(updated.stderr, /_JSON/);

    const compared = run(({ comparison }) => { comparison[key] = sha(changed); });
    fails(compared, line("VALIDATE_JSON"), line("PREVIEW_JSON"));
    assert.doesNotMatch(compared.stderr, /comparison\.json/);
    writeFileSync(join(stage, file), contents[file]);
  }
});

test("linked job files and a linked jobs directory fail", { skip: process.platform === "win32" }, t => {
  const { root, stage, files, contents, run } = fixture(t);
  for (const { file } of files) {
    const target = join(root, "target");
    writeFileSync(target, contents[file]);
    rmSync(join(stage, file));
    symlinkSync(target, join(stage, file));
    fails(run(), /symbolic link/);
    rmSync(join(stage, file));
    writeFileSync(join(stage, file), contents[file]);
  }
  renameSync(join(stage, "jobs"), join(root, "jobs"));
  symlinkSync(join(root, "jobs"), join(stage, "jobs"));
  fails(run(), /symbolic link/);
});

test("missing files, invalid JSON and wrong arguments fail clearly", t => {
  const { stage, paths, args, run } = fixture(t);
  for (const [key, label] of [["comparison", /comparison\.json/], ["validate", /VALIDATE_JSON/], ["preview", /PREVIEW_JSON/]]) {
    run();
    writeFileSync(paths[key], "{" + secret);
    fails(command(...args), label, /not valid JSON/);
    writeFileSync(paths[key], "null");
    fails(command(...args), label);
    rmSync(paths[key]);
    fails(command(...args), label, /missing or unreadable/);
  }
  fails(command(), /Use node check-preview\.mjs/);
  fails(command(...args, secret), /Use node check-preview\.mjs/);
  assert.equal(run().status, 0);
  fails(command(args[0], args[2], args[1]), /argument order/);
  rmSync(join(stage, "jobs/calculation.ts"));
  fails(run(), /calculation\.ts is missing/);
});
