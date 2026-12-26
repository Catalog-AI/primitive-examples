import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { hash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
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
  copyFileSync(new URL("./check-job-input.mjs", import.meta.url), join(dir, "check-job-input.mjs"));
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
export function terminalProgress() {}
export async function runFreeSample(options) {
  if (Object.keys(options).join() !== "progress" || options.progress !== terminalProgress) throw failure;
  log("run with terminal progress");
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

test("a generated request explains rejected input without printing it or opening the queue", (t) => {
  const cwd = tempDir(t);
  writeFileSync(join(cwd, "job.mjs"), "export const echo = input => input;");
  const init = spawnSync(process.execPath, [command, "--init", "--from", "./job.mjs#echo"], {
    cwd, env: {}, encoding: "utf8", timeout: 10_000,
  });
  assert.equal(init.status, 0, init.stderr);
  const worker = join(cwd, "first-job", "worker.mjs");
  for (const [input, message] of [
    [`{"${canary}":1,\n  "${canary}":2}`, "Line 2, column 3. Give each field a unique name in this object."],
    [`{"${canary}":}`, "Use one JSON value without a byte order mark or trailing commas."],
  ]) {
    const result = run(t, ["request", "demo-1"], worker, tmpdir(), input);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr, message + "\n");
  }
  assert.equal(existsSync(join(cwd, "first-job", "requests.sqlite")), false);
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
  assert.match(help.stdout, /--init --example\n[\s\S]*route\.mjs[\s\S]*route\.md[\s\S]*node --test route\.test\.mjs/);
  assert.match(help.stdout, /--init --forecast\n +Create forecast-worker [\s\S]*never runs the forecast[\s\S]*--stage-job/);
  assert.match(help.stdout, /work-checked ID --timeout-ms 1200000 < sample\.json/);
  assert.match(help.stdout, /After a timeout, confirm again/);
  assert.equal(help.stderr, "");
  for (const args of [["--unknown"], [canary], [""], ["--json", "--json"], ["--json", "--help"]]) {
    const result = run(t, args, script);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^Unexpected arguments/);
    assert.match(result.stderr, /Usage: primitive-first-worker/);
    assert.match(result.stderr, /primitive-first-worker --help/);
    assert.ok(Buffer.byteLength(result.stderr) < 1024);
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

test("--init and trial commands refuse a workspace redirect without writing to either directory", (t) => {
  const cwd = tempDir(t);
  const chosen = join(cwd, "reports");
  mkdirSync(chosen);
  for (const args of [
    ["--init"], ["--init", "--example"], ["--init", "--forecast"], ["--stage-job", "one", "quote", "out"],
    ["--compare-job", "out"], ["--check-preview", "out", "local.json", "preview.json"],
    ["--check-entry"], ["--check-entry", "./report.ts#report"],
  ]) {
    const result = spawnSync(process.execPath, [command, ...args], {
      cwd, encoding: "utf8", timeout: 10_000,
      env: { npm_lifecycle_event: "npx", INIT_CWD: chosen },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--workspaces=false/);
  }
  assert.deepEqual(readdirSync(cwd), ["reports"]);
  assert.deepEqual(readdirSync(chosen), []);
});

test("trial commands reject missing arguments, option mixing and extra operands before dispatch", (t) => {
  const { script, log, marker } = withHostedMock(t);
  const help = run(t, ["--help"], script).stdout;
  assert.match(help, /--stage-job COMPLETED_ID JOB_NAME NEW_DIRECTORY \[--name LABEL\] \[--timeout-seconds N\] < sample\.json/);
  assert.match(help, /--compare-job DIRECTORY \[--timeout-seconds N\] < sample\.json\n +Review/);
  assert.match(help, /--check-preview DIRECTORY VALIDATE_JSON PREVIEW_JSON/);
  assert.match(help, /--check-entry \[\.\/path\/to\/file\.mts#exportName\]\n +Optional/);
  for (const args of [
    ["--stage-job"], ["--stage-job", "id", "name"], ["--stage-job", "id", "name", "--run-free-sample"],
    ["--stage-job", "id", "name", "output", "--separate-state"], ["--init", "--from", "--stage-job"],
    ["--compare-job"], ["--compare-job", ""], ["--compare-job", "--json"], ["--compare-job", "out", "extra"],
    ["--check-preview", "out", "validate"], ["--check-preview", "--help", "a", "b"],
    ["--check-preview", "out", "a", "b", "extra"],
    ["--compare-job", "out", "--timeout-seconds"],
    ["--stage-job", "x", "quote", "out", "--max-credit-micro-usd", "10000"],
    ["--stage-job", "x", "quote", "out", "--name"], ["--stage-job", "x", "quote", "out", "--name", "v/2"],
    ["--stage-job", "x", "quote", "out", "--name", "v2", "--name", "v3"],
    ["--stage-job", "x", "quote", "out", "--timeout-seconds", "120", "--name", "v2"],
    ["--compare-job", "out", "--name", "v2"],
    ["--compare-job", "out", "--timeout-seconds", "60", "--timeout-seconds", "70"],
    ["--check-preview", "out", "a", "b", "--max-credit-micro-usd", "10000", "--timeout-seconds", "60"],
    ["--check-entry", "./report.ts#report", "--timeout-seconds", "60"],
    ["--check-entry", ""], ["--check-entry", "--help"], ["--check-entry", canary, canary],
    ["--check-entry", "--separate-state"], ["--check-entry", canary, "--separate-state"],
  ]) {
    const child = run(t, args, script);
    assert.equal(child.status, 2);
    assert.equal(child.stdout, "");
    assert.match(child.stderr, /^Unexpected arguments/);
  }
  assert.ok(!existsSync(log) && !existsSync(marker));
});

test("a trial forwards stdin, stdout, stderr and exit status without caller settings", (t) => {
  const { script, log, marker } = withHostedMock(t);
  const dir = join(dirname(script), "bring-a-job");
  mkdirSync(dir);
  writeFileSync(join(dir, "replay.mjs"), `import { readFileSync } from "node:fs";
if (process.env.FIRST_WORKER_CANARY || process.execArgv.length) throw new Error("unexpected setting");
process.stdout.write(readFileSync(0));
console.error(process.argv[2]);
process.exitCode = 7;
`);
  const result = run(t, ["--compare-job", "trial files"], script, tmpdir(), "original bytes\n");
  assert.equal(result.status, 7);
  assert.equal(result.stdout, "original bytes\n");
  assert.equal(result.stderr, "trial files\n");

  writeFileSync(join(dir, "check-entry.mjs"), `if (process.env.FIRST_WORKER_CANARY) throw new Error("unexpected setting");
console.log(JSON.stringify([process.execArgv, process.argv.slice(2)]));
`);
  for (const operands of [[], ["./report.mts#report"]]) {
    const entry = run(t, ["--check-entry", ...operands], script);
    assert.equal(entry.status, 0, entry.stderr);
    assert.deepEqual(JSON.parse(entry.stdout), [["--experimental-vm-modules"], operands]);
  }
  assert.ok(!existsSync(log) && !existsSync(marker));
});

test("--check-entry checks a named or saved entry without running it, writing files or needing a worker", (t) => {
  const cwd = tempDir(t);
  const file = join(cwd, "report.ts");
  const spec = "./report.ts#report";
  // Evaluation would leave a file and then throw.
  const source = `process.getBuiltinModule("node:fs").writeFileSync("loaded", "");
export const report = (row: { units: number }) => row.units * 125;
throw new Error("${canary}");
`;
  const check = (status, ...args) => {
    const child = spawnSync(process.execPath, [command, "--check-entry", ...args], {
      cwd, env: {}, encoding: "utf8", timeout: 10_000,
    });
    assert.equal(child.status, status, child.stderr);
    assert.ok(!(child.stdout + child.stderr).includes(canary));
    if (status) assert.equal(child.stdout, "");
    return status ? child.stderr : child.stdout;
  };
  writeFileSync(file, source);
  assert.match(check(0, spec), /Static ESM link passed/);
  assert.match(check(1), /job\.json/);
  assert.match(check(1, "./report.ts#missing"), /selected export/);
  assert.match(check(1, `./${canary}.ts#report`), /Use the original/);
  assert.deepEqual(readdirSync(cwd), ["report.ts"]);

  mkdirSync(join(cwd, "first-job"));
  writeFileSync(join(cwd, "first-job", "job.json"), JSON.stringify({ spec, sha256: hash("sha256", source) }));
  assert.match(check(0), /Static ESM link passed/);
  writeFileSync(file, `import "${canary}";\n${source}`);
  assert.match(check(1), /differs/);
  assert.match(check(1, spec), /package or alias/);
  assert.deepEqual(readdirSync(cwd).sort(), ["first-job", "report.ts"]);
  assert.deepEqual(readdirSync(join(cwd, "first-job")), ["job.json"]);
});

test("--stage-job uses only the named queue for a shared ID and input", t => {
  const cwd = tempDir(t);
  const input = '{"units":4}';
  const run = (args, status = 0, bytes = input) => {
    const child = spawnSync(process.execPath, args, {
      cwd, env: {}, input: bytes, encoding: "utf8", timeout: 15_000,
    });
    assert.equal(child.status, status, child.stderr);
    return status ? child.stderr : child.stdout;
  };
  function finish(label, factor) {
    const name = label ? ["--name", label, "--separate-state"] : [];
    const worker = label ? "first-job-v2/worker.mjs" : "first-job/worker.mjs";
    const file = label ? "./updated.ts" : "./initial.ts";
    writeFileSync(join(cwd, file), `export const price = ({units}: {units: number}) => units * ${factor};`);
    run([command, "--init", "--from", file + "#price", ...name]);
    if (label) run([worker, "prepare-state"]);
    run([worker, "request", "order-1"]);
    return JSON.parse(run([worker, "work-checked", "order-1"])).sha256;
  }
  const original = finish("", 5);
  const updated = finish("v2", 9);
  assert.notEqual(original, updated);
  const queues = () => ["first-job/requests.sqlite", "first-job-v2/state/requests.sqlite"]
    .map(path => readFileSync(join(cwd, path)));
  const before = queues();
  const stage = [command, "--stage-job", "order-1", "measure", "review", "--name"];
  const timeout = ["--timeout-seconds", "120"];
  assert.match(run([...stage, "missing"], 1), /first-job-missing/);
  assert.match(run([...stage, "v2"], 1, input + "\n"), /Confirm a completed request in first-job-v2/);
  assert.ok(!existsSync(join(cwd, "review")));
  assert.match(run([...stage, "v2", ...timeout]), /locally from first-job-v2\//);
  assert.equal(JSON.parse(readFileSync(join(cwd, "review/comparison.json"))).resultSha256, updated);
  assert.deepEqual(readFileSync(join(cwd, "review/jobs/calculation.ts")), readFileSync(join(cwd, "updated.ts")));
  assert.equal(JSON.parse(run([command, "--compare-job", "review", ...timeout])).matchesSavedResult, true);
  assert.deepEqual(queues(), before);
});

test("--stage-job refuses a linked app worker", { skip: process.platform === "win32" }, (t) => {
  const cwd = tempDir(t);
  const outside = tempDir(t);
  for (const file of ["job.json", "check-job-input.mjs", "worker.mjs"]) writeFileSync(join(outside, file), "");
  symlinkSync(outside, join(cwd, "first-job"));
  const child = spawnSync(process.execPath, [command, "--stage-job", "one", "quote", "out"], {
    cwd, env: {}, input: "{}", encoding: "utf8", timeout: 10_000,
  });
  assert.equal(child.status, 1);
  assert.match(child.stderr, /trusted app root/);
  assert.deepEqual(readdirSync(cwd), ["first-job"]);
});

for (const separate of [false, true]) {
  test("a saved job reaches both offline previews" + (separate ? " with separate state" : ""), (t) => {
    const cwd = realpathSync(tempDir(t));
    const sample = '{"units":3}';
    const invoke = (args, status = 0, input = sample) => {
      const child = spawnSync(process.execPath, args, {
        cwd, input, encoding: "utf8", timeout: 15_000,
        env: { npm_lifecycle_event: "npx", INIT_CWD: cwd },
      });
      assert.equal(child.status, status, child.stderr);
      if (status) assert.equal(child.stdout, "");
      return status ? child.stderr : child.stdout;
    };
    // The marker makes an accidental import visible, even if the caller hides stdout.
    writeFileSync(join(cwd, "report.ts"), `import { writeFileSync } from "node:fs";
writeFileSync(new URL("./loaded", import.meta.url), "");
export const report = (row: { units: number }) => row.units * 125;
`);
    const stage = [command, "--stage-job", "one", "quote", "trial files"];
    const compare = [command, "--compare-job", "trial files"];
    const check = [command, "--check-preview", "trial files", "local.json", "preview.json"];
    const worker = "first-job/worker.mjs";
    const dir = join(cwd, "trial files");
    const db = join(cwd, "first-job", separate ? "state" : "", "requests.sqlite");
    assert.match(invoke(stage, 1), /trusted app root/);
    invoke([command, "--init", "--from", "./report.ts#report", ...(separate ? ["--separate-state"] : [])]);
    if (separate) invoke([worker, "prepare-state"]);
    invoke([worker, "request", "one"]);
    assert.match(invoke(stage, 1), /Confirm a completed request/);
    invoke([worker, "work-next", "--id", "one"]);
    rmSync(join(cwd, "loaded"));
    const saved = readFileSync(db);
    assert.match(invoke(stage, 1, sample + "\n"), /Confirm a completed request/);
    assert.equal(existsSync(dir), false);
    assert.match(invoke(stage), /Staged jobs\/quote.ts locally/);
    assert.match(invoke(stage, 1), /unused output path/);
    assert.equal(existsSync(join(cwd, "loaded")), false);
    invoke(compare, 1, sample + "\n");

    const proof = JSON.parse(readFileSync(join(dir, "comparison.json")));
    const files = ["quote.ts", "quote.json", "calculation.ts"].map((name, i) => ({
      file: "jobs/" + name, bytes: statSync(join(dir, "jobs", name)).size,
      digest: [proof.entrySha256, proof.manifestSha256, proof.sourceSha256][i],
    }));
    const record = {
      schemaVersion: 1, status: "preview", mode: "offline", backend: "local-process",
      name: "quote", entry: "jobs/quote.ts", timeoutSeconds: 30, maxAttempts: 1,
      files, bytes: 500, digest: "a".repeat(64), bodyHash: "b".repeat(64),
      priceRevision: "test", reservedSeconds: 90, maxCreditMicroUsd: 9000, maxIncrementalMicroUsd: 0,
    };
    for (const [file, operation] of [["local.json", "validate"], ["preview.json", "deploy"]]) {
      writeFileSync(join(cwd, file), JSON.stringify({ ...record, operation }));
    }
    assert.match(invoke(check), /Both offline previews match/);
    const limit = [...check, "--max-credit-micro-usd"];
    assert.match(invoke([...limit, "9000"]), /within your limit of 9000/);
    assert.match(invoke([...limit, "8999"], 1), /exceeds --max-credit-micro-usd/);
    assert.match(invoke([...limit, "9e3"], 2), /nonnegative whole number/);
    writeFileSync(join(cwd, "preview.json"), "{}");
    assert.match(invoke(check, 1), /Preview check failed/);
    const loaded = join(dir, "jobs", "loaded");
    assert.equal(existsSync(loaded), false);
    assert.deepEqual(JSON.parse(invoke(compare)), { mode: "local", matchesSavedResult: true, job: "quote" });
    assert.equal(existsSync(loaded), true);
    assert.deepEqual(readFileSync(db), saved);
  });
}

test("--init --example previews and queues an editable report in a private project", (t) => {
  const cwd = tempDir(t);
  const invoke = (dir, args, input) => {
    const child = spawnSync(process.execPath, args, { cwd: dir, input, env: {}, encoding: "utf8", timeout: 10_000 });
    assert.equal(child.status, 0, child.stderr);
    return child.stdout;
  };
  const setup = invoke(cwd, [command, "--init", "--example"]);
  assert.match(setup, /--stage-job inside invoice-worker with the same ID and sample.json/);
  assert.match(setup, /cd \.\/invoice-worker[\s\S]*preview < sample.json[\s\S]*request demo-1[\s\S]*confirm demo-1[\s\S]*work-checked demo-1[\s\S]*result-checked demo-1[\s\S]*route\.mjs[\s\S]*route\.md[\s\S]*node --test route\.test\.mjs/);
  assert.deepEqual(readdirSync(cwd), ["invoice-worker"]);
  const app = join(cwd, "invoice-worker");
  assert.deepEqual(readdirSync(app).sort(), [
    "first-job", "report.mts", "route.d.mts", "route.md", "route.mjs", "route.test.mjs", "sample.json",
  ]);
  // The package verifier runs route.test.mjs. Here, check only the copies.
  for (const name of ["route.mjs", "route.d.mts", "route.test.mjs", "route.md"]) {
    const source = name === "route.test.mjs" ? name + ".template" : name;
    assert.deepEqual(readFileSync(join(app, name)), readFileSync(new URL("./invoice-job/" + source, import.meta.url)));
    if (process.platform !== "win32") assert.equal(statSync(join(app, name)).mode & 0o777, 0o600);
  }
  const worker = "first-job/worker.mjs";
  const sample = readFileSync(join(app, "sample.json"));
  const db = join(app, "first-job", "requests.sqlite");
  const guide = readFileSync(join(app, "first-job", "README.md"), "utf8");
  assert.ok(guide.includes("inside `invoice-worker/`"));
  assert.ok(guide.includes("`./invoice-worker/first-job/client.mjs`"));
  assert.doesNotMatch(guide, /app package that owns|From the parent directory/);
  assert.match(guide, /import\("\.\/report\.mts"\)/);
  assert.equal(existsSync(db), false);
  const preview = invoke(app, [worker, "preview"], sample);
  assert.equal(preview, '{"count":3,"total":250}\n');
  assert.equal(existsSync(db), false);
  assert.deepEqual(JSON.parse(invoke(app, [worker, "request", "demo-1"], sample)),
    { id: "demo-1", status: "pending" });
  assert.equal(JSON.parse(invoke(app, [worker, "work-next"])).id, "demo-1");
  assert.equal(invoke(app, [worker, "result", "demo-1"]), preview);

  const saved = readFileSync(db);
  const staged = invoke(app, [command, "--stage-job", "demo-1", "measure", "review"], sample);
  assert.match(staged, /original array for --compare-job/);
  const compared = invoke(app, [command, "--compare-job", "review"], sample);
  assert.deepEqual(JSON.parse(compared), { mode: "local", matchesSavedResult: true, job: "measure" });
  assert.deepEqual(readFileSync(db), saved);

  const entry = join(app, "report.mts");
  writeFileSync(entry, "export const buildReport = (amounts: number[]) => amounts.length;\n");
  invoke(app, [command, "--init", "--from", "./report.mts#buildReport", "--name", "v2"]);
  assert.equal(invoke(app, ["first-job-v2/worker.mjs", "preview"], sample), "3\n");
  assert.equal(invoke(app, [worker, "result", "demo-1"]), preview);
});

test("--example needs exactly --init --example and refuses occupied destinations", (t) => {
  const cwd = tempDir(t);
  const path = join(cwd, "invoice-worker");
  const cli = (...args) => spawnSync(process.execPath, [command, ...args], {
    cwd, env: {}, encoding: "utf8", timeout: 10_000,
  });
  for (const args of [["--example"], ["--init", "--example", "--name", "v2"],
    ["--init", "--example", "--from", "./report.mts#buildReport"]]) {
    assert.equal(cli(...args).status, 2);
  }
  assert.deepEqual(readdirSync(cwd), []);
  writeFileSync(path, "existing");
  assert.equal(cli("--init", "--example").status, 1);
  assert.equal(readFileSync(path, "utf8"), "existing");
  rmSync(path);
  mkdirSync(path);
  const occupied = cli("--init", "--example");
  assert.equal(occupied.status, 1);
  assert.match(occupied.stderr, /separate queue.*confirm.*same ID and input bytes/);
  assert.deepEqual(readdirSync(path), []);
});

test("--init --example refuses live and dangling links", { skip: process.platform === "win32" }, (t) => {
  const outside = tempDir(t);
  for (const target of [outside, join(outside, "missing")]) {
    const cwd = tempDir(t);
    symlinkSync(target, join(cwd, "invoice-worker"));
    const result = spawnSync(process.execPath, [command, "--init", "--example"], { cwd, env: {}, timeout: 10_000 });
    assert.equal(result.status, 1);
    assert.deepEqual(readdirSync(outside), []);
  }
});

for (const separate of [false, true]) {
  test("--init --forecast takes one request from save to local comparison" + (separate ? " with separate state" : ""), (t) => {
    const cwd = tempDir(t);
    const app = join(cwd, "forecast-worker");
    const invoke = (dir, args, { input, status = 0 } = {}) => {
      const child = spawnSync(process.execPath, args, { cwd: dir, input, env: {}, encoding: "utf8", timeout: 40_000 });
      assert.equal(child.status, status, child.stderr);
      return status ? child.stderr : child.stdout;
    };
    const setup = invoke(cwd, [command, "--init", "--forecast", ...(separate ? ["--separate-state"] : [])]);
    assert.deepEqual(readdirSync(cwd), ["forecast-worker"]);
    assert.deepEqual(readdirSync(app).sort(), ["first-job", "forecast.ts", "package.json", "route-demo.mjs", "sample.json"]);
    for (const [name, asset] of [["forecast.ts", "forecast.ts"], ["sample.json", "forecast-sample.json"], ["route-demo.mjs", "forecast-http.mjs.template"]]) {
      assert.deepEqual(readFileSync(join(app, name)), readFileSync(new URL("./bring-a-job/" + asset, import.meta.url)));
    }
    assert.deepEqual(JSON.parse(readFileSync(join(app, "package.json"), "utf8")), { private: true, type: "module" });
    if (process.platform !== "win32") {
      assert.equal(statSync(app).mode & 0o777, 0o700);
      for (const name of ["forecast.ts", "package.json", "route-demo.mjs", "sample.json"]) {
        assert.equal(statSync(join(app, name)).mode & 0o777, 0o600);
      }
    }
    const job = JSON.parse(readFileSync(join(app, "first-job", "job.json"), "utf8"));
    assert.equal(job.spec, "./forecast.ts#forecast");
    assert.equal(job.state, separate ? "separate" : undefined);
    assert.match(readFileSync(join(app, "first-job", ".gitignore"), "utf8"), /^\*\.sqlite\*$/m);
    const db = join(app, "first-job", separate ? "state" : "", "requests.sqlite");
    assert.equal(existsSync(db), false);

    const guide = readFileSync(join(app, "first-job", "README.md"), "utf8");
    const path = /request demo-1 < sample\.json[\s\S]*(?:work-next --id|work-checked) demo-1[\s\S]*--stage-job demo-1 measure review < sample\.json[\s\S]*review all three files before comparing[\s\S]*--compare-job review < sample\.json/;
    for (const text of [setup, guide]) {
      assert.match(text, path);
      assert.match(text, /work-checked demo-1(?: --timeout-ms \d+)? < sample\.json[\s\S]*result-checked demo-1 < sample\.json/);
      assert.doesNotMatch(text, /first-worker@/);
      const prepare = text.indexOf("worker.mjs prepare-state");
      assert.equal(prepare !== -1, separate);
      assert.ok(prepare < text.indexOf("request demo-1"));
    }
    assert.match(guide, /import\("\.\/forecast\.ts"\)/);
    assert.match(guide, /typeof job\?\.forecast !== "function"/);
    assert.doesNotMatch(guide, /buildReport|src\/report|app package that owns|From the parent directory/);
    assert.equal(guide.includes("--name v2 --separate-state"), separate);

    const worker = "first-job/worker.mjs";
    const input = readFileSync(join(app, "sample.json"));
    if (separate) {
      assert.match(invoke(app, [worker, "request", "demo-1"], { input, status: 1 }), /No prepared queue/);
      invoke(app, [worker, "prepare-state"]);
    }
    assert.deepEqual(JSON.parse(invoke(app, [worker, "request", "demo-1"], { input })), { id: "demo-1", status: "pending" });
    assert.equal(existsSync(db), true);
    const output = join(cwd, "review");
    const stage = [command, "--stage-job", "demo-1", "measure", output];
    assert.match(invoke(app, stage, { input, status: 1 }), /Confirm a completed request/);
    assert.equal(existsSync(output), false);
    const receipt = JSON.parse(invoke(app, [worker, "work-next", "--id", "demo-1"]));
    assert.equal(receipt.id, "demo-1");
    assert.equal(receipt.status, "succeeded");
    assert.deepEqual(JSON.parse(invoke(app, [worker, "summary"])), { pending: 0, completed: 1 });

    invoke(app, stage, { input });
    assert.match(invoke(app, stage, { input, status: 1 }), /unused output path/);
    assert.deepEqual(readdirSync(join(output, "jobs")).sort(), ["calculation.ts", "measure.json", "measure.ts"]);
    assert.deepEqual(readFileSync(join(output, "jobs", "calculation.ts")), readFileSync(join(app, "forecast.ts")));
    assert.deepEqual(JSON.parse(invoke(app, [command, "--compare-job", output], { input })),
      { mode: "local", matchesSavedResult: true, job: "measure" });
  });
}

for (const [flag, app, expected] of [
  ["--example", "invoice-worker", '"total":250'],
  ["--forecast", "forecast-worker", '"matchesSavedResult":true'],
]) {
  for (const separate of [false, true]) {
    test(`--init ${flag} blocks each run from the parent in a fresh shell${separate ? " with separate state" : ""}`,
      { skip: process.platform === "win32" }, (t) => {
      const cwd = realpathSync(tempDir(t));
      const bin = tempDir(t);
      // A bare cd can enter a different project via CDPATH.
      mkdirSync(join(bin, app));
      symlinkSync(process.execPath, join(bin, "node"));
      writeFileSync(join(bin, "primitive-first-worker"), '#!/bin/sh\nexec node "$CLI" "$@"\n', { mode: 0o755 });
      const sh = (script) => {
        const child = spawnSync("/bin/sh", ["-c", script], {
          cwd, encoding: "utf8", timeout: 40_000,
          env: { PATH: `${bin}:/usr/bin:/bin`, CDPATH: bin, CLI: command, TMPDIR: tmpdir() },
        });
        assert.equal(child.status, 0, child.stderr);
        return child.stdout;
      };
      // An unrelated parent worker that leaves a marker if any block runs it.
      mkdirSync(join(cwd, "first-job"));
      writeFileSync(join(cwd, "first-job", "worker.mjs"), `import { writeFileSync } from "node:fs";
writeFileSync(new URL("./ran", import.meta.url), "");
`);
      writeFileSync(join(cwd, "sample.json"), '"decoy"\n');

      const setup = sh(`primitive-first-worker --init ${flag}${separate ? " --separate-state" : ""}`);
      const pattern = /^ +\(cd [\s\S]*?\)$/gm;
      const blocks = setup.match(pattern);
      assert.doesNotMatch(setup.replace(pattern, ""), /^ +\S/m); // No block relies on an earlier cd.
      assert.equal(setup.split("prepare-state").length - 1, separate ? 1 : 0);
      assert.ok(blocks?.length && setup.includes("Stop and review"));
      assert.ok(setup.indexOf("Stop and review") < setup.indexOf(blocks[0]));

      // The package verifier runs route.test.mjs. Run every other block here.
      const outputs = blocks.filter((block) => !block.includes("--test")).map((block) => sh(`${block} && pwd`));
      assert.deepEqual([...setup.matchAll(/worker\.mjs (\S+) demo-1 < sample\.json/g)].map(m => m[1]),
        ["request", "confirm", "work-checked", "result-checked"]);
      assert.doesNotMatch(setup, /work-next --id demo-1|worker\.mjs result demo-1/);
      const offset = separate ? 1 : 0;
      assert.equal(outputs.length, (flag === "--example" ? 4 : 6) + offset);
      const reply = index => JSON.parse(outputs[offset + index].split("\n")[0]);
      assert.deepEqual(reply(1), { id: "demo-1", status: "pending" });
      assert.equal(reply(2).status, "succeeded");
      if (flag === "--example") {
        assert.deepEqual(
          readFileSync(join(cwd, app, "route.d.mts")),
          readFileSync(new URL("./invoice-job/route.d.mts", import.meta.url)),
        );
      }
      for (const output of outputs) assert.ok(output.endsWith(cwd + "\n"));
      assert.ok(outputs.at(-1).includes(expected));
      assert.deepEqual(readdirSync(join(cwd, "first-job")), ["worker.mjs"]);
      assert.deepEqual(readdirSync(cwd).sort(), ["first-job", app, "sample.json"].sort());
    });
  }
}

test("--init --forecast never runs code during setup and needs all three assets before writing", (t) => {
  const { script, log, marker } = withHostedMock(t);
  const dir = dirname(script);
  const loaded = join(dir, "loaded");
  for (const file of ["function-worker.mjs", "first-job.md"]) {
    copyFileSync(new URL("./" + file, import.meta.url), join(dir, file));
  }
  mkdirSync(join(dir, "own-function"));
  mkdirSync(join(dir, "bring-a-job"));
  // Setup only copies these files, so placeholders are enough.
  for (const file of ["own-function/serve.mjs", "function-client.mjs", "function-client.d.mts",
    "function-route.mjs.template", "function-route.d.mts", "../LICENSE"]) {
    writeFileSync(join(dir, file), "placeholder");
  }
  const assets = {
    "forecast-http.mjs.template": 'throw new Error("must not load demo")',
    "forecast.ts": `import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(loaded)}, "");
export const forecast = (row: { seed: number }) => row.seed;
`,
    "forecast-sample.json": '{"seed":1}\n',
  };
  const install = (cwd) => spawnSync(process.execPath, [script, "--init", "--forecast"], {
    cwd, env: {}, encoding: "utf8", timeout: 10_000,
  });
  for (const missing of Object.keys(assets)) {
    for (const [name, data] of Object.entries(assets)) writeFileSync(join(dir, "bring-a-job", name), data);
    rmSync(join(dir, "bring-a-job", missing));
    const cwd = tempDir(t);
    const result = install(cwd);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^Could not create the starter\./);
    assert.deepEqual(readdirSync(cwd), []);
  }
  for (const [name, data] of Object.entries(assets)) writeFileSync(join(dir, "bring-a-job", name), data);
  const cwd = tempDir(t);
  const result = install(cwd);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readdirSync(cwd), ["forecast-worker"]);
  for (const path of [loaded, log, marker]) assert.equal(existsSync(path), false);
});

test("--forecast rejects other options and leaves occupied destinations alone", (t) => {
  const cwd = tempDir(t);
  const path = join(cwd, "forecast-worker");
  const cli = (...args) => spawnSync(process.execPath, [command, ...args], {
    cwd, env: {}, encoding: "utf8", timeout: 10_000,
  });
  for (const args of [["--forecast"], ["--init", "--forecast", "--name", "v2"], ["--init", "--forecast", "--example"],
    ["--init", "--forecast", "--from", "./forecast.ts#forecast"], ["--init", "--separate-state", "--forecast"],
    ["--init", "--forecast", "--separate-state", "--separate-state"]]) {
    const result = cli(...args);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^Unexpected arguments/);
  }
  assert.deepEqual(readdirSync(cwd), []);
  const refuse = () => {
    const result = cli("--init", "--forecast");
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /forecast-worker already exists.*separate queue.*confirm.*same ID and input bytes/);
  };
  writeFileSync(path, "existing");
  refuse();
  assert.equal(readFileSync(path, "utf8"), "existing");
  rmSync(path);
  mkdirSync(path);
  refuse();
  assert.deepEqual(readdirSync(path), []);
});

test("--init --forecast refuses live and dangling links", { skip: process.platform === "win32" }, (t) => {
  const outside = tempDir(t);
  for (const target of [outside, join(outside, "missing")]) {
    const cwd = tempDir(t);
    symlinkSync(target, join(cwd, "forecast-worker"));
    const result = spawnSync(process.execPath, [command, "--init", "--forecast"], { cwd, env: {}, timeout: 10_000 });
    assert.equal(result.status, 1);
    assert.deepEqual(readdirSync(outside), []);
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
  assert.deepEqual(readdirSync(path).sort(), [".gitignore", "LICENSE", "README.md", "check-result-sdk.mjs", "check-result.mjs", "jobs", "package.json", "save-csv.mjs", "verify-job.mjs", "worker.mjs", "worker.test.mjs"]);
  for (const file of ["README.md", "worker.mjs", "worker.test.mjs", "save-csv.mjs", "verify-job.mjs", "check-result.mjs", "check-result-sdk.mjs", "jobs/csv-export.ts", "jobs/csv-export.json"]) {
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
  for (const part of ["--run-free-sample [--save-csv NEW_FILE]", "Do not run the trial again", "real job on primitivesystems.dev", "200 synthetic rows", "shared, limited capacity", "explicit approval", "requests cleanup"]) {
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
  for (const file of ["README.md", "worker.mjs", "worker.test.mjs", "save-csv.mjs", "verify-job.mjs", "check-result.mjs", "check-result-sdk.mjs", "jobs/csv-export.ts", "jobs/csv-export.json"]) {
    writeFileSync(join(dir, "first-export", file), "placeholder");
  }
  writeFileSync(join(dir, "../LICENSE"), "placeholder");
  const init = spawnSync(process.execPath, [script, "--init"], {
    cwd: tempDir(t), env: {}, encoding: "utf8", timeout: 10_000,
  });
  assert.equal(init.status, 0, init.stderr);
  assert.equal(existsSync(log), false);
});

test("--run-free-sample rejects all other combinations without importing the hosted client", (t) => {
  const { script, marker, log } = withHostedMock(t);
  const flag = "--run-free-sample";
  const combinations = ["--json", "--check-input", "--init", "--help", flag, canary, ""].flatMap((other) => [[flag, other], [other, flag]]);
  const save = "--save-csv";
  const file = canary + ".csv";
  const invalidNames = ["", "../" + file, "/" + file, "dir/" + file, "dir\\" + file, ".hidden.csv",
    "--help.csv", "a b.csv", file + "\n", canary, "a".repeat(125) + ".csv"];
  for (const args of [
    ...combinations, [flag + "=true"], [flag + " "], [save, file], [save, file, flag],
    [flag, save], [flag, save, file, "--separate-state"], [flag, save, file, flag],
    [flag, save, file, save, file], ["--json", save, file], ["--init", save, file],
    ...invalidNames.map(name => [flag, save, name]),
  ]) {
    const result = run(t, args, script);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^Unexpected arguments/);
  }
  assert.equal(existsSync(log), false);
  assert.equal(existsSync(marker), false);
});

test("--save-csv checks the destination before importing the hosted client", {
  skip: !["darwin", "linux"].includes(process.platform),
}, (t) => {
  const { script, log, marker } = withHostedMock(t);
  const cwd = realpathSync(tempDir(t));
  writeFileSync(join(cwd, "existing.csv"), "keep");
  mkdirSync(join(cwd, "directory.csv"));
  symlinkSync("existing.csv", join(cwd, "link.csv"));
  symlinkSync("missing", join(cwd, "dangling.csv"));
  for (const name of ["existing.csv", "directory.csv", "link.csv", "dangling.csv", "moved.csv"]) {
    const env = name === "moved.csv" ? { npm_lifecycle_event: "npx", INIT_CWD: join(cwd, "elsewhere") } : {};
    const result = spawnSync(process.execPath, [script, "--run-free-sample", "--save-csv", name], {
      cwd, env, encoding: "utf8", timeout: 10_000,
    });
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, name === "moved.csv" ? /--workspaces=false/ : /No request was sent/);
    assert.ok(!result.stderr.includes(name));
  }
  assert.deepEqual(readdirSync(cwd).sort(), ["dangling.csv", "directory.csv", "existing.csv", "link.csv"]);
  assert.equal(readFileSync(join(cwd, "existing.csv"), "utf8"), "keep");
  assert.equal(existsSync(log), false);
  assert.equal(existsSync(marker), false);
});

test("--run-free-sample runs the hosted client exactly once", (t) => {
  const { script, marker, log } = withHostedMock(t);
  const result = run(t, ["--run-free-sample"], script);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout, JSON.stringify(sample, null, 2) + "\n");
  assert.equal(readFileSync(log, "utf8"), "import\nrun with terminal progress\n");
  assert.equal(existsSync(marker), false);
});

// run() also checks that the raw error, which contains the canary, stays hidden.
test("a failed hosted sample prints only the sanitized message and is not retried", (t) => {
  const { script, log } = withHostedMock(t, "run");
  const result = run(t, ["--run-free-sample"], script);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr, sanitized + "\n");
  assert.equal(readFileSync(log, "utf8"), "import\nrun with terminal progress\n");
});

test("a hosted client that cannot load fails without details", (t) => {
  for (const { script } of [withStandIn(t), withHostedMock(t, "load")]) {
    const result = run(t, ["--run-free-sample"], script);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr, "Could not load the hosted sample. No request was sent.\n");
  }
});
