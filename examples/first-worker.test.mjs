import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const command = fileURLToPath(new URL("./first-worker.mjs", import.meta.url));
const sha256 = "0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e";
const canary = "caller-value-must-not-appear";

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), "first worker "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// Run from an unrelated directory and check that it stays empty.
function run(t, args = [], script = command) {
  const cwd = tempDir(t);
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: "utf8",
    env: { FIRST_WORKER_CANARY: canary },
    timeout: 70_000,
  });
  assert.equal(result.error, undefined);
  assert.deepEqual(readdirSync(cwd), []);
  assert.ok(!(result.stdout + result.stderr).includes(canary));
  return result;
}

// Copy the command beside a stand-in exercise that records its environment.
function withStandIn(t, { writes = "duplicate ? 2 : 1", exitCode = 0 } = {}) {
  const dir = join(tempDir(t), "examples");
  mkdirSync(dir);
  const script = join(dir, "first-worker.mjs");
  const marker = join(dir, "environment.json");
  copyFileSync(command, script);
  writeFileSync(
    join(dir, "worker-crash.mjs"),
    `import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(marker)}, JSON.stringify(process.env));
const duplicate = process.argv[2] === "--duplicate";
console.log(JSON.stringify({ exits: [42, 0], writes: ${writes}, rows: 100000, sha256: "${sha256}" }));
process.exitCode = ${exitCode};
`,
  );
  return { script, marker };
}

test("--json prints one stable observation from the real exercise", (t) => {
  const result = run(t, ["--json"]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  const common = { exits: [42, 0], rows: 100_000, sha256 };
  const observation = JSON.parse(result.stdout);
  assert.deepEqual(observation, {
    schemaVersion: 1,
    exercise: "first-worker",
    csvsEqual: true,
    cases: [
      { requestId: "same", records: 1, ...common },
      { requestId: "changed", records: 2, ...common },
    ],
  });
  assert.equal(result.stdout, JSON.stringify(observation) + "\n");
});

test("no arguments prints the finding and one guide link", (t) => {
  const result = run(t);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.match(result.stdout, /Both retries produce identical CSVs/);
  assert.match(result.stdout, /Same request ID on retry +1 record$/m);
  assert.match(result.stdout, /Changed request ID on retry +2 records$/m);
  assert.match(result.stdout, /^Keep a workload local if /m);
  assert.match(result.stdout, /^See \S+\/docs\/first-worker\.md$/m);
  assert.equal(result.stdout.match(/\w+:\/\//g).length, 1);
});

test("--help and bad arguments do not start the exercise", (t) => {
  const { script, marker } = withStandIn(t);
  const help = run(t, ["--help"], script);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /^Usage: primitive-first-worker/);
  assert.equal(help.stderr, "");
  for (const args of [["--unknown"], [canary], [""], ["--json", "--json"], ["--json", "--help"]]) {
    const result = run(t, args, script);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^Unexpected arguments/);
    assert.match(result.stderr, /Usage: primitive-first-worker/);
  }
  assert.equal(existsSync(marker), false);
});

test("the exercise does not receive the caller's environment", (t) => {
  const { script, marker } = withStandIn(t);
  const result = run(t, ["--json"], script);
  assert.equal(result.status, 0, result.stderr);
  const environment = readFileSync(marker, "utf8");
  assert.ok(!environment.includes("FIRST_WORKER_CANARY"));
  assert.ok(!environment.includes(canary));
});

test("a failed exercise reports no finding", (t) => {
  const failures = [
    [{ writes: "1" }, /changed request ID case printed an unexpected result/],
    [{ exitCode: 3 }, /same request ID case stopped with exit code 3/],
  ];
  for (const [options, reason] of failures) {
    const { script } = withStandIn(t, options);
    for (const args of [[], ["--json"]]) {
      const result = run(t, args, script);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, "");
      assert.match(result.stderr, /^No finding to report\. /);
      assert.match(result.stderr, reason);
    }
  }
});

test("--init installs a standalone worker once, leaving existing files alone", (t) => {
  const cwd = tempDir(t);
  const path = join(cwd, "first-export");
  const install = (...args) => spawnSync(process.execPath, [command, "--init", ...args], {
    cwd, env: {}, encoding: "utf8", timeout: 10_000,
  });
  assert.equal(install("other").status, 2);
  assert.deepEqual(readdirSync(cwd), []);
  const first = install();
  assert.equal(first.status, 0, first.stderr);
  assert.deepEqual(readdirSync(path).sort(), [".gitignore", "LICENSE", "README.md", "jobs", "package.json", "verify-job.mjs", "worker.mjs", "worker.test.mjs"]);
  for (const file of ["README.md", "worker.mjs", "worker.test.mjs", "verify-job.mjs", "jobs/csv-export.ts", "jobs/csv-export.json"]) {
    assert.deepEqual(readFileSync(join(path, file)), readFileSync(new URL("./first-export/" + file, import.meta.url)));
  }
  const manifest = JSON.parse(readFileSync(join(path, "package.json"), "utf8"));
  assert.deepEqual(manifest, { private: true, type: "module", scripts: { test: "node --test worker.test.mjs" } });
  const worker = join(path, "worker.mjs");
  writeFileSync(worker, "my changes");
  assert.equal(install().status, 1);
  assert.equal(readFileSync(worker, "utf8"), "my changes");
});

test("--init refuses to write through an existing directory link", { skip: process.platform === "win32" }, (t) => {
  const cwd = tempDir(t);
  const outside = tempDir(t);
  symlinkSync(outside, join(cwd, "first-export"));
  const result = spawnSync(process.execPath, [command, "--init"], { cwd, env: {}, timeout: 10_000 });
  assert.equal(result.status, 1);
  assert.deepEqual(readdirSync(outside), []);
});
