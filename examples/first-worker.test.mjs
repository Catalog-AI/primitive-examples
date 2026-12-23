import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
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

const tempKey = process.platform === "win32" ? "TEMP" : "TMPDIR";

// Run from an unrelated directory and check that it stays empty.
function run(t, args = [], script = command, scratch = tmpdir(), input) {
  const cwd = tempDir(t);
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd,
    input,
    encoding: "utf8",
    env: { [tempKey]: scratch, FIRST_WORKER_CANARY: canary },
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

const sample = {
  backend: "fixture", rows: 200, attempts: [42, 0], replayMatched: true, writes: 1,
  bytes: 1593, sha256: "0".repeat(64), anonymousStatus: 401, costMicroUsd: 0,
  queueMs: 1, executionMs: 2, elapsedMs: 3, deletionRequested: true, tokenRevoked: true,
};
const sanitized = "Fixed failure message from the mock.";

// Build a sparse package whose hosted client is a mock with no network code.
// It logs each import and run. The real client is never copied or loaded.
function withHostedMock(t, fault) {
  const { script, marker } = withStandIn(t);
  const dir = dirname(script);
  const log = join(dir, "hosted.log");
  writeFileSync(join(dir, "../package.json"), JSON.stringify({ private: true, type: "module" }));
  writeFileSync(
    join(dir, "hosted-export.mjs"),
    `import { appendFileSync } from "node:fs";
const log = (event) => appendFileSync(${JSON.stringify(log)}, event + "\\n");
log("import");
const failure = new Error("HTTP 429. ${canary}");
if (${fault === "load"}) throw failure;
export async function runFreeSample(...options) {
  log("run with " + options.length + " arguments");
  if (${fault === "run"}) throw failure;
  return ${JSON.stringify(sample)};
}
export const failureMessage = (error, options) =>
  error === failure && options?.workerCli === true ? ${JSON.stringify(sanitized)} : "unexpected failureMessage arguments";
`,
  );
  return { script, marker, log };
}

test("--check-input uses only stdin and never runs either worker", (t) => {
  const { script, log, marker } = withHostedMock(t);
  copyFileSync(new URL("./check-job-input.mjs", import.meta.url), join(dirname(script), "check-job-input.mjs"));
  const check = (input) => {
    const result = run(t, ["--check-input"], script, tmpdir(), input);
    assert.equal(result.stderr, "");
    const summary = JSON.parse(result.stdout);
    assert.equal(result.status, summary.ok ? 0 : 1);
    return summary;
  };

  const sample = JSON.stringify({ [canary]: "9007199254740993", amount: 1.25 });
  assert.deepEqual(check(sample + "\n"), {
    ok: true, fileBytes: sample.length + 1, serializedBytes: sample.length,
    remainingBytes: 262144 - sample.length,
  });
  for (const [input, code] of [
    [`{"${canary}":9007199254740993}`, "number"],
    ["9007199254740992", "unsafe_integer"],
    ["1.00000000000000001", "number"],
    [`{"${canary}":}`, "syntax"],
    ['{"sku":1,"sku":2}', "duplicate"],
    ["{} {}", "syntax"],
    [Buffer.from([0xff]), "encoding"],
  ]) {
    const summary = check(input);
    assert.equal(summary.error.code, code);
    assert.doesNotMatch(JSON.stringify(summary), /900719925474099|1\.00000000000000001|sku/);
  }
  const limit = JSON.stringify("é".repeat(131071));
  assert.equal(check(limit).remainingBytes, 0);
  assert.equal(check(limit + "\n").error.code, "file_size");
  assert.equal(run(t, ["--check-input", canary], script).status, 2);
  assert.equal(run(t, ["--check-input", "--save", canary], script).status, 2);
  assert.equal(existsSync(log), false);
  assert.equal(existsSync(marker), false);
});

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

test("the exercise gets the chosen temporary directory without unrelated caller values", (t) => {
  const { script, marker } = withStandIn(t);
  const scratch = tempDir(t);
  const result = run(t, ["--json"], script, scratch);
  assert.equal(result.status, 0, result.stderr);
  const environment = readFileSync(marker, "utf8");
  assert.equal(JSON.parse(environment)[tempKey], scratch);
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

test("--init refuses a workspace redirect without writing to either directory", (t) => {
  const cwd = tempDir(t);
  const chosen = join(cwd, "reports");
  mkdirSync(chosen);
  const result = spawnSync(process.execPath, [command, "--init"], {
    cwd, encoding: "utf8", timeout: 10_000,
    env: { npm_lifecycle_event: "npx", INIT_CWD: chosen },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /--workspaces=false/);
  assert.deepEqual(readdirSync(cwd), ["reports"]);
  assert.deepEqual(readdirSync(chosen), []);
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
  assert.deepEqual(readdirSync(path).sort(), [".gitignore", "LICENSE", "README.md", "check-result-sdk.mjs", "check-result.mjs", "jobs", "package.json", "verify-job.mjs", "worker.mjs", "worker.test.mjs"]);
  for (const file of ["README.md", "worker.mjs", "worker.test.mjs", "verify-job.mjs", "check-result.mjs", "check-result-sdk.mjs", "jobs/csv-export.ts", "jobs/csv-export.json"]) {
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

test("--help discloses what the hosted sample does", (t) => {
  const { script } = withHostedMock(t);
  const help = run(t, ["--help"], script).stdout.replace(/\s+/g, " ");
  for (const part of ["--run-free-sample", "real job on primitivesystems.dev", "200 synthetic rows", "shared, limited capacity", "explicit approval", "requests cleanup"]) {
    assert.ok(help.includes(part), part);
  }
});

test("offline options never import the hosted client", (t) => {
  const { script, log } = withHostedMock(t);
  for (const args of [[], ["--json"], ["--help"]]) {
    const result = run(t, args, script);
    assert.equal(result.status, 0, result.stderr);
  }
  // --init only copies these files, so placeholders are enough.
  const dir = dirname(script);
  mkdirSync(join(dir, "first-export/jobs"), { recursive: true });
  for (const file of ["README.md", "worker.mjs", "worker.test.mjs", "verify-job.mjs", "check-result.mjs", "check-result-sdk.mjs", "jobs/csv-export.ts", "jobs/csv-export.json"]) {
    writeFileSync(join(dir, "first-export", file), "placeholder");
  }
  writeFileSync(join(dir, "../LICENSE"), "placeholder");
  const init = spawnSync(process.execPath, [script, "--init"], {
    cwd: tempDir(t), env: {}, encoding: "utf8", timeout: 10_000,
  });
  assert.equal(init.status, 0, init.stderr);
  assert.equal(existsSync(log), false);
});

test("--run-free-sample with anything else runs nothing", (t) => {
  const { script, marker, log } = withHostedMock(t);
  const flag = "--run-free-sample";
  const combinations = ["--json", "--check-input", "--init", "--help", flag, canary, ""].flatMap((other) => [[flag, other], [other, flag]]);
  for (const args of [...combinations, [flag + "=true"], [flag + " "]]) {
    const result = run(t, args, script);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^Unexpected arguments/);
  }
  assert.equal(existsSync(log), false);
  assert.equal(existsSync(marker), false);
});

test("--run-free-sample runs the hosted client exactly once", (t) => {
  const { script, marker, log } = withHostedMock(t);
  const result = run(t, ["--run-free-sample"], script);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout, JSON.stringify(sample, null, 2) + "\n");
  assert.equal(readFileSync(log, "utf8"), "import\nrun with 0 arguments\n");
  assert.equal(existsSync(marker), false);
});

// run() also checks that the raw error, which contains the canary, stays hidden.
test("a failed hosted sample prints only the sanitized message and is not retried", (t) => {
  const { script, log } = withHostedMock(t, "run");
  const result = run(t, ["--run-free-sample"], script);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr, sanitized + "\n");
  assert.equal(readFileSync(log, "utf8"), "import\nrun with 0 arguments\n");
});

test("a hosted client that cannot load fails without details", (t) => {
  for (const { script } of [withStandIn(t), withHostedMock(t, "load")]) {
    const result = run(t, ["--run-free-sample"], script);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr, "Could not load the hosted sample. No request was sent.\n");
  }
});
