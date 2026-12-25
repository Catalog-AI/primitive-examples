// Node 24.20+ on the 24.x line. Black-box checks for --init --from FILE#EXPORT.
// Every file is synthetic and lives in a new temporary directory.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const command = fileURLToPath(new URL("./first-worker.mjs", import.meta.url));
const worker = join("first-job", "worker.mjs");
const canary = "sample-value-must-not-appear";
const windows = process.platform === "win32";
const env = { [windows ? "TEMP" : "TMPDIR"]: tmpdir() };

// The only side effect is one line in the marker file on each import.
// The input alone decides whether the function returns, throws or waits.
function source(marker, extension) {
  const typed = extension !== "mjs";
  return `import { appendFileSync } from "node:fs";
appendFileSync(${JSON.stringify(marker)}, "imported\\n");
${typed ? "type Input = { mode?: string; note?: string; values: number[] };\n" : ""}
export ${typed ? "" : "async "}function buildReport(input${typed ? ": Input" : ""}) {
  if (input.mode === "throw") throw new Error("${canary} " + input.note);
  if (input.mode === "wait") return new Promise(() => { setInterval(() => {}, 1000); });
  return { label: "Résumé ✓", total: input.values.reduce((sum, value) => sum + value, 0) };
}
`;
}

function makeApp(t, extension = "ts", type = "module") {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "own function ")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const app = join(root, "my app");
  const marker = join(root, "imports.log");
  const entry = join(app, "src", `report.${extension}`);
  mkdirSync(join(app, "src"), { recursive: true });
  writeFileSync(join(app, "package.json"), JSON.stringify({ private: true, type }));
  writeFileSync(entry, source(marker, extension));
  return { root, app, marker, entry };
}

function run(cwd, args, options) {
  const result = spawnSync(process.execPath, args, {
    cwd, env, encoding: "utf8", timeout: 30_000, killSignal: "SIGKILL", ...options,
  });
  // A command may reject its input before reading all of it.
  if (result.error?.code !== "EPIPE") assert.ifError(result.error);
  return result;
}

const init = (app, from = "./src/report.ts#buildReport", options) =>
  run(app, [command, "--init", "--from", from], options);
const job = (app, args, input) => run(app, [worker, ...args], { input });

function passed(result) {
  assert.equal(result.status, 0, result.stderr);
  return result;
}

function printed(result, expected) {
  const value = JSON.parse(passed(result).stdout);
  for (const [name, wanted] of Object.entries(expected)) assert.equal(value[name], wanted, name);
  return value;
}

function failed(result, label) {
  const output = result.stdout + result.stderr;
  assert.ok(result.status > 0, label);
  assert.ok(output.trim(), label);
  assert.ok(Buffer.byteLength(output) <= 4096, label);
  assert.ok(!output.includes(canary), label);
  assert.doesNotMatch(output, /^\s+at /m, label);
}

function assertPending(app) {
  printed(job(app, ["status", "demo-1"]), { id: "demo-1", status: "pending" });
  const result = job(app, ["result", "demo-1"]);
  failed(result);
  assert.equal(result.stdout, "");
}

function rejectedPreview(result, message) {
  failed(result);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, message);
  assert.doesNotMatch(result.stderr, /own function |report\.mjs|worker\.mjs|still pending|saved status/);
}

test("check-module checks this worker's pinned export without calling it or opening a queue", t => {
  const { app, entry, marker } = makeApp(t);
  const setup = passed(init(app)).stdout;
  assert.match(setup, /node first-job\/worker\.mjs check-module[\s\S]*request demo-1/);
  assert(!existsSync(marker));
  failed(job(app, ["check-module", "extra"]));
  assert(!existsSync(marker));
  // The function needs input to run, but this check only imports the module.
  printed(job(app, ["check-module"]), { status: "loaded" });
  assert(!existsSync(join(app, "first-job", "requests.sqlite")));
  appendFileSync(entry, "// changed\n");
  const changed = job(app, ["check-module"]);
  failed(changed);
  assert.match(changed.stderr, /entry file changed/);
  assert.equal(readFileSync(marker, "utf8"), "imported\n");
});

test("check-module fails before saving for an alias, missing export or early exit", t => {
  for (const [source, message] of [
    [`export { quote } from "@/pricing/${canary}"`, /tsconfig paths/],
    ["export const other = 1", /must be a function/],
    ["process.exit(0)", /exited before/],
  ]) {
    const { app, entry } = makeApp(t);
    writeFileSync(entry, source);
    passed(init(app, "./src/report.ts#quote"));
    const result = job(app, ["check-module"]);
    failed(result);
    assert.match(result.stderr, message);
    assert.equal(result.stdout, "");
    assert(!existsSync(join(app, "first-job", "requests.sqlite")));
  }
});

test("preview prints the same JSON as result without creating or changing the queue", t => {
  const { app, marker } = makeApp(t);
  const input = JSON.stringify({ values: [2, 3], note: canary });
  passed(init(app));
  const directory = join(app, "first-job");
  const database = join(directory, "requests.sqlite");
  const files = readdirSync(directory);
  const preview = value => passed(job(app, ["preview"], value)).stdout;
  const expected = preview(input);
  assert.equal(expected, '{"label":"Résumé ✓","total":5}\n');
  assert.equal(readFileSync(marker, "utf8"), "imported\n");
  assert(!existsSync(database));
  assert.deepEqual(readdirSync(directory), files);

  passed(job(app, ["request", "demo-1"], input));
  const pending = readFileSync(database);
  assert.equal(preview('{"values":[40,2]}'), '{"label":"Résumé ✓","total":42}\n');
  assert.deepEqual(readFileSync(database), pending);
  assertPending(app);

  passed(job(app, ["work-next"]));
  const done = readFileSync(database);
  assert.equal(preview(input), expected);
  assert.deepEqual(readFileSync(database), done);
  assert.equal(passed(job(app, ["result", "demo-1"])).stdout, expected);
});

test("preview rejects extra arguments, invalid bytes and changed entries before import", t => {
  const { app, marker, entry } = makeApp(t);
  const input = '{"values":[1]}';
  passed(init(app));
  rejectedPreview(job(app, ["preview", "demo-1"], input), /without other arguments/);
  for (const [value, issue] of [
    ["", /Use one JSON value/],
    [`{"${canary}":1,}`, /Use one JSON value/],
    [`{"${canary}":1,\n  "${canary}":2}`, /Line 2, column 3\. Give each field a unique name/],
    ['{"values":[9007199254740993]}', /This number would change/],
    [Buffer.from([0x22, 0xff, 0x22]), /UTF-8/],
    [JSON.stringify("x".repeat(262143)), /within 256 KiB/],
  ]) rejectedPreview(job(app, ["preview"], value), issue);

  const original = readFileSync(entry);
  appendFileSync(entry, "// changed\n");
  rejectedPreview(job(app, ["preview"], input), /entry file changed/);
  rmSync(entry);
  rejectedPreview(job(app, ["preview"], input), /Could not calculate/);
  if (!windows) {
    const target = join(app, "original.ts");
    writeFileSync(target, original);
    symlinkSync(target, entry);
    rejectedPreview(job(app, ["preview"], input), /without symbolic links/);
  }
  assert(!existsSync(marker));
  assert(!existsSync(join(app, "first-job", "requests.sqlite")));
});

for (const [name, code, issue] of [
  ["failed import", 'import "./missing.mjs"', /could not load the job module/],
  ["non-function", "export const report = 5", /must be a function/],
  ["throw", "export function report(note) { throw Error(note) }", /Could not calculate/],
  ["rejection", "export const report = note => Promise.reject(Error(note))", /Could not calculate/],
  ["unsettled promise", "export const report = () => new Promise(() => {})", /never finished/],
  ["detached throw", "export function report(note) { setImmediate(() => { throw Error(note) }); return 2 }", /outside the awaited call/],
  ["early exit", "export const report = () => process.exit(0)", /exited before printing a result/],
  ["missing result", "export const report = () => undefined", /Return plain JSON/],
  ["lossy result", "export const report = () => new Date(0)", /Return plain JSON/],
  ["oversized result", "export const report = () => 'x'.repeat(262144)", /within 256 KiB/],
]) {
  test(`preview reports ${name} without exposing input or printing a result`, t => {
    const { app, entry } = makeApp(t, "mjs");
    writeFileSync(entry, code);
    passed(init(app, "./src/report.mjs#report"));
    const result = job(app, ["preview"], JSON.stringify(canary));
    rejectedPreview(result, issue);
    assert.match(result.stderr, /Preview saved no request/);
    assert(!existsSync(join(app, "first-job", "requests.sqlite")));
  });
}

// Each command is a new process, so work-next always resumes a saved request.
for (const [extension, type] of [["ts", "module"], ["mjs", "module"], ["mts", "commonjs"]]) {
  test(`a .${extension} function in a ${type} app stays unloaded until work-next runs the saved request`, (t) => {
    const { root, app, marker, entry } = makeApp(t, extension, type);
    const files = () => readdirSync(root, { recursive: true })
      .filter((name) => !(name + sep).startsWith(join("my app", "first-job") + sep)).sort();
    const before = files();
    const original = readFileSync(entry);
    const setup = passed(init(app, `./src/report.${extension}#buildReport`));
    if (extension !== "ts") assert.doesNotMatch(setup.stdout, /nearest package\.json/);
    assert.ok(existsSync(join(app, worker)));
    assert.deepEqual(files(), before);
    assert.deepEqual(readFileSync(entry), original);

    const input = JSON.stringify({ note: canary, values: [2, 3] });
    const pending = { id: "demo-1", status: "pending" };
    printed(job(app, ["request", "demo-1"], input), pending);
    printed(job(app, ["request", "demo-1"], input), pending);
    // The same value in different bytes is still a conflict.
    failed(job(app, ["request", "demo-1"], input + " "));
    assertPending(app);
    assert.equal(existsSync(marker), false);

    const output = JSON.stringify({ label: "Résumé ✓", total: 5 });
    const succeeded = { id: "demo-1", status: "succeeded" };
    const saved = printed(job(app, ["work-next"]), {
      ...succeeded,
      bytes: Buffer.byteLength(output),
      sha256: createHash("sha256").update(output).digest("hex"),
    });
    const imports = readFileSync(marker, "utf8");
    assert.match(imports, /^imported\n/);

    assert.deepEqual(printed(job(app, ["status", "demo-1"]), succeeded), saved);
    printed(job(app, ["request", "demo-1"], input), succeeded);
    failed(job(app, ["request", "demo-1"], JSON.stringify({ note: canary, values: [9] })));
    assert.equal(passed(job(app, ["result", "demo-1"])).stdout, output + "\n");
    assert.equal(readFileSync(marker, "utf8"), imports);
    printed(job(app, ["work-next"]), { status: "idle" });
  });
}

for (const flags of [[], ["--name", "v2", "--separate-state"]]) {
  const directory = flags.length ? "first-job-v2" : "first-job";
  test(`the printed steps recover a lost reply for ${directory} with the original bytes`, { skip: windows }, t => {
    const { app, marker } = makeApp(t);
    const setup = passed(run(app, [command, "--init", "--from", "./src/report.ts#buildReport", ...flags])).stdout;
    const commands = setup.split("\n").filter(line => /^ +node /.test(line)).map(line => line.trim());
    const cli = `node ${directory}/worker.mjs`;
    const shell = script => spawnSync("/bin/sh", ["-c", script], {
      cwd: app, env: { PATH: dirname(process.execPath) }, encoding: "utf8", timeout: 15_000,
    });
    printed(shell(commands.shift()), { status: "loaded" });
    if (flags.length) printed(shell(commands.shift()), { status: "prepared" });
    assert.deepEqual(commands, ["request", "confirm", "work-checked", "result-checked"]
      .map(action => `${cli} ${action} demo-1 < sample.json`));
    const [save, confirm, work, result] = commands;
    const sample = join(app, "sample.json");
    const input = '{"values":[2,3]}';
    printed(run(app, [`${directory}/worker.mjs`, "request", "other"], { input }), { status: "pending" });
    writeFileSync(sample, input);
    passed(shell(save)); // Discard the receipt. Never repeat the save.
    printed(shell(confirm), { status: "pending" });
    writeFileSync(sample, input + "\n");
    printed(shell(confirm), { status: "conflict" });
    const conflict = shell(work);
    failed(conflict);
    assert.equal(conflict.stdout, "");
    assert.equal(readFileSync(marker, "utf8"), "imported\n"); // check-module only

    writeFileSync(sample, input);
    const timed = "work-checked demo-1 --timeout-ms 1200000";
    assert.ok(setup.includes(timed));
    const bounded = flags.length && ["darwin", "linux"].includes(process.platform);
    printed(shell(bounded ? work.replace("work-checked demo-1", timed) : work), { id: "demo-1", status: "succeeded" });
    printed(shell(result), { label: "Résumé ✓", total: 5 });
    writeFileSync(sample, input + "\n");
    const mismatch = shell(result);
    failed(mismatch);
    assert.equal(mismatch.stdout, "");
    assert.equal(readFileSync(marker, "utf8"), "imported\nimported\n");
    printed(run(app, [`${directory}/worker.mjs`, "status", "other"]), { status: "pending" });
  });
}

test("the generated Node walkthrough stops on conflicting input before pickup or retrieval", { skip: windows }, t => {
  const { app, marker } = makeApp(t, "mts", "commonjs");
  passed(init(app, "./src/report.mts#buildReport"));
  const guide = readFileSync(join(app, "first-job", "README.md"), "utf8").split("## Queue work from Node")[1];
  const [queue, reader, commands] = [...guide.matchAll(/```(?:js|sh)\n([\s\S]*?)\n```/g)].map(m => m[1]);
  writeFileSync(join(app, "queue.mjs"), queue);
  writeFileSync(join(app, "read-result.mjs"), reader);
  const replay = () => spawnSync("/bin/sh", ["-c", commands], {
    cwd: app, env: { PATH: dirname(process.execPath) }, encoding: "utf8", timeout: 15_000,
  });

  const input = '{"values":[2,3]}';
  passed(job(app, ["request", "demo-1"], input));
  writeFileSync(join(app, "sample.json"), '{"values":[4,5]}');
  const conflict = replay();
  assert.equal(conflict.status, 1, conflict.stdout);
  assert.deepEqual(JSON.parse(conflict.stdout), { ok: false, outcome: "unknown" });
  assertPending(app);
  assert.equal(existsSync(marker), false);

  writeFileSync(join(app, "sample.json"), input);
  const lines = passed(replay()).stdout.trim().split("\n");
  assert.deepEqual(JSON.parse(lines.at(-1)), { ok: true, value: { label: "Résumé ✓", total: 5 } });
});

// The control for .mts. Node reads the same source as CommonJS when it is .ts.
test("a .ts ES module in a commonjs app does not load and stays pending", (t) => {
  const { app, marker } = makeApp(t, "ts", "commonjs");
  const hint = /If .*ESM exports.*nearest package\.json.*"commonjs".*\.mts.*--init --from.*--name/s;
  const setup = passed(init(app));
  assert.match(setup.stdout, hint);
  assert.ok(setup.stdout.indexOf("--name") < setup.stdout.indexOf("node first-job/worker.mjs request"));
  passed(job(app, ["request", "demo-1"], '{"values":[2,3]}'));
  const result = job(app, ["work-next"]);
  failed(result);
  assert.match(result.stderr, /Node could not load the job module/);
  assert.match(result.stderr, hint);
  assert.equal(existsSync(marker), false);
  assertPending(app);
});

test("a .ts entry can export a CommonJS function in a nested package", (t) => {
  const { app, entry } = makeApp(t);
  writeFileSync(join(app, "src", "package.json"), '{"type":"commonjs"}');
  writeFileSync(entry, "exports.buildReport = (n: number) => n * 2;");
  passed(init(app));
  printed(job(app, ["request", "demo-1"], "3"), { status: "pending" });
  printed(job(app, ["work-next"]), { status: "succeeded" });
  assert.equal(passed(job(app, ["result", "demo-1"])).stdout, "6\n");
});

test("init rejects unsafe or unusable entries without importing or creating anything", (t) => {
  const { root, app, marker, entry } = makeApp(t);
  const outside = join(root, "outside.mjs");
  writeFileSync(outside, source(marker, "mjs"));
  writeFileSync(join(app, "src", "report.js"), source(marker, "mjs"));
  // These files exist, so only their extensions can cause the refusal.
  const refused = ["d.ts", "d.mts", "cts", "d.cts"];
  for (const extension of refused) {
    writeFileSync(join(app, "src", `report.${extension}`), source(marker, extension));
  }
  if (!windows) symlinkSync(outside, join(app, "src", "linked.mjs"));

  const rejects = (from, label = from) => {
    failed(init(app, from), label);
    assert.equal(existsSync(join(app, "first-job")), false, label);
    assert.equal(existsSync(marker), false, label);
  };
  for (const from of [
    "./src/missing.ts#buildReport",
    `${entry}#buildReport`,
    "../outside.mjs#buildReport",
    "./src/../../outside.mjs#buildReport",
    "./src/report.js#buildReport",
    ...refused.map((extension) => `./src/report.${extension}#buildReport`),
    "./src/report.ts",
    "./src/report.ts#",
    "./src/report.ts#build-report",
    ...(windows ? [] : ["./src/linked.mjs#buildReport"]),
  ]) rejects(from);

  if (!windows) {
    symlinkSync(join(app, "src"), join(app, "linked"));
    rejects("./linked/report.ts#buildReport");
  }
});

test("the app resolves its own imports only when work starts", (t) => {
  const { app } = makeApp(t, "mjs");
  const file = join(app, "src", "importer.mjs");
  writeFileSync(file, 'export { buildReport } from "./dependency.mjs";');
  passed(init(app, "./src/importer.mjs#buildReport"));
  passed(job(app, ["request", "demo-1"], '{"values":[1]}'));
  const missing = job(app, ["work-next"]);
  failed(missing);
  assert.match(missing.stderr, /Node could not load the job module/);
  assert.match(missing.stderr, /explicit file extensions/);
  assert.doesNotMatch(missing.stderr, /nearest package\.json/);
  assert.match(missing.stderr, /tsconfig paths and bundler aliases/);
  assert.doesNotMatch(missing.stderr, /dependency\.mjs/);
  assertPending(app);
  writeFileSync(join(app, "src", "dependency.mjs"), "export const buildReport = () => 42;");
  printed(job(app, ["work-next"]), { status: "succeeded" });
  assert.equal(passed(job(app, ["result", "demo-1"])).stdout, "42\n");
});

test("init refuses a workspace redirect", (t) => {
  const { app, marker } = makeApp(t);
  const chosen = join(app, "packages");
  mkdirSync(chosen);
  failed(init(app, undefined, { env: { ...env, npm_lifecycle_event: "npx", INIT_CWD: chosen } }));
  assert.deepEqual(readdirSync(app).sort(), ["package.json", "packages", "src"]);
  assert.deepEqual(readdirSync(chosen), []);
  assert.equal(existsSync(marker), false);
});

test("init leaves an existing file, directory or installed job alone", (t) => {
  const { app } = makeApp(t);
  const target = join(app, "first-job");
  writeFileSync(target, "mine");
  failed(init(app));
  assert.equal(readFileSync(target, "utf8"), "mine");

  rmSync(target);
  mkdirSync(target);
  failed(init(app));
  assert.deepEqual(readdirSync(target), []);

  rmSync(target, { recursive: true });
  passed(init(app));
  writeFileSync(join(app, worker), "my changes");
  failed(init(app));
  assert.equal(readFileSync(join(app, worker), "utf8"), "my changes");
});

test("init does not write through a live or dangling link", { skip: windows }, (t) => {
  for (const live of [true, false]) {
    const { root, app } = makeApp(t);
    const outside = join(root, "outside");
    const target = join(app, "first-job");
    if (live) mkdirSync(outside);
    symlinkSync(outside, target);
    failed(init(app));
    assert.ok(lstatSync(target).isSymbolicLink());
    if (live) assert.deepEqual(readdirSync(outside), []);
    else assert.equal(existsSync(outside), false);
  }
});

test("request rejects bad input and IDs without saving a job", (t) => {
  const { app, marker } = makeApp(t);
  passed(init(app));
  for (const [label, input] of [
    ["empty", ""],
    ["truncated", `{"note":"${canary}"`],
    ["two values", `{"note":"${canary}"} {}`],
    ["invalid UTF-8", Buffer.from([0x22, 0xff, 0x22])],
    ["duplicate key", `{"note":"${canary}","note":1}`],
    ["escaped duplicate key", `{"note":"${canary}","\\u006eote":1}`],
    ["oversized", JSON.stringify(canary + "x".repeat(1024 * 1024))],
  ]) failed(job(app, ["request", "demo-1"], input), label);
  for (const id of ["", "../escape"]) {
    failed(job(app, ["request", id], '{"values":[1]}'), `ID ${JSON.stringify(id)}`);
  }
  failed(job(app, ["status", "demo-1"]));
  assert.equal(existsSync(marker), false);
  printed(job(app, ["work-next"]), { status: "idle" });
});

test("--input-file finishes a first job after a restart using the exact file bytes", t => {
  const { root, app, marker } = makeApp(t);
  passed(init(app));
  const folder = join(root, "my inputs");
  const file = join(folder, "first job.json");
  const input = '{ "note": "é", "values": [2,3] }\n';
  const output = '{"label":"Résumé ✓","total":5}\n';
  mkdirSync(folder);
  writeFileSync(file, input);
  // The caller is outside the app. Its different, valid stdin must be ignored.
  const call = (args, path = "first job.json") =>
    run(folder, [join(app, worker), ...args, "--input-file", path], { input: '{"values":[9]}' });

  assert.equal(passed(call(["preview"])).stdout, output);
  assert.equal(existsSync(join(app, "first-job", "requests.sqlite")), false);
  printed(call(["request", "demo-1"]), { id: "demo-1", status: "pending" });
  printed(call(["confirm", "demo-1"], file), { id: "demo-1", status: "pending" });
  printed(job(app, ["confirm", "demo-1"], input), { status: "pending" });
  printed(job(app, ["confirm", "demo-1"], input.trimEnd()), { status: "conflict" });

  writeFileSync(file, input.trimEnd());
  printed(call(["confirm", "demo-1"]), { status: "conflict" });
  const changed = call(["work-checked", "demo-1"]);
  failed(changed);
  assert.equal(changed.stdout, "");
  assert.equal(readFileSync(marker, "utf8"), "imported\n"); // preview only

  writeFileSync(file, input);
  printed(call(["work-checked", "demo-1"]), { id: "demo-1", status: "succeeded" });
  assert.equal(passed(call(["result-checked", "demo-1"], file)).stdout, output);
  assert.equal(passed(job(app, ["result-checked", "demo-1"], input)).stdout, output);
  assert.equal(readFileSync(marker, "utf8"), "imported\nimported\n");
});

test("--input-file rejects bad input, shapes and commands before import or queue writes", t => {
  const { app, marker } = makeApp(t);
  passed(init(app));
  const database = join(app, "first-job", "requests.sqlite");
  const input = '{"values":[2,3]}';
  const option = ["--input-file", "sample.json"];
  writeFileSync(join(app, "sample.json"), input);
  // Stdin is always valid here, so a silent fallback to it would be caught.
  const rejects = (...args) => {
    const label = JSON.stringify(args);
    const result = job(app, args, input);
    failed(result, label);
    assert.equal(result.stdout, "", label);
    assert.equal(existsSync(marker), false, label);
  };
  const bad = ["missing.json", "src"];
  for (const bytes of ["", `{"${canary}":1,}`, `{"${canary}":1,"${canary}":2}`,
    '{"values":[9007199254740993]}', Buffer.from([0x22, 0xff, 0x22])]) {
    const name = `bad-${bad.length}.json`;
    writeFileSync(join(app, name), bytes);
    bad.push(name);
  }
  for (const path of bad) {
    for (const args of [["preview"], ["request", "new"]]) rejects(...args, "--input-file", path);
  }
  assert.equal(existsSync(database), false);

  for (const id of ["done", "waiting"]) passed(job(app, ["request", id], input));
  passed(job(app, ["work-next", "--id", "done"]));
  rmSync(marker);
  const saved = readFileSync(database);
  for (const path of bad) {
    for (const args of [["request", "new"], ["confirm", "waiting"], ["work-checked", "waiting"],
      ["result-checked", "done"]]) rejects(...args, "--input-file", path);
  }
  for (const args of [
    ["preview", "--input-file"], ["preview", "--input-file", ""], ["preview", "--input-file=sample.json"],
    ["preview", "sample.json"], ["preview", ...option, "extra"], ["preview", ...option, ...option],
    ["request", ...option], ["request", ...option, "new"], ["request", "../escape", ...option],
    ["work-checked", "waiting", ...option, "--timeout-ms", "10000"],
    // These commands do not support the option.
    ["request-checked", "new", ...option], ["check-module", ...option], ["status", "done", ...option],
    ["result", "done", ...option], ["work-next", ...option], ["work-next", "--id", "waiting", ...option],
    ["pending", ...option], ["summary", ...option], ["serve", ...option],
  ]) rejects(...args);
  assert.ok(readFileSync(database).equals(saved));
  printed(job(app, ["confirm", "waiting", ...option]), { id: "waiting", status: "pending" });
});

test("work-next fails when a helper exits cleanly instead of returning a result", (t) => {
  const { app, entry } = makeApp(t);
  writeFileSync(entry, "export function buildReport(rows: number[]) { if (!rows.length) process.exit(0); return rows.length; }");
  passed(init(app));
  passed(job(app, ["request", "demo-1"], "[]"));
  const stopped = job(app, ["work-next"]);
  failed(stopped);
  assert.equal(stopped.stdout, "");
  assert.match(stopped.stderr, /status demo-1/);
  assertPending(app);

  passed(job(app, ["request", "demo-2"], "[8]"));
  printed(job(app, ["work-next", "--id", "demo-2"]), { id: "demo-2", status: "succeeded", bytes: 1 });
  assert.equal(passed(job(app, ["result", "demo-2"])).stdout, "1\n");
});

test("a throw leaves the request pending and available to the next worker", (t) => {
  const { app, marker } = makeApp(t);
  passed(init(app));
  passed(job(app, ["request", "demo-1"], JSON.stringify({ mode: "throw", note: canary, values: [] })));
  for (let attempt = 0; attempt < 2; attempt++) {
    rmSync(marker, { force: true });
    failed(job(app, ["work-next"]));
    assert.ok(existsSync(marker));
    assertPending(app);
  }
});

test("work-next --id finishes one later request without changing the blocking one", (t) => {
  const { app, marker } = makeApp(t);
  passed(init(app));
  const next = (...args) => job(app, ["work-next", ...args]);
  const missing = (label) => {
    const result = next("--id", "missing-9");
    failed(result, label);
    assert.match(result.stderr, /No saved request has this ID/, label);
  };
  const waiting = () => JSON.parse(passed(job(app, ["pending"])).stdout);
  assert.deepEqual(waiting(), { ids: [], more: false });
  assert.equal(existsSync(join(app, "first-job", "requests.sqlite")), false);
  failed(job(app, ["pending", "extra"]));
  missing("empty queue");

  const wrongFields = JSON.stringify({ note: canary, values: canary });
  for (const [id, input] of [
    ["bad-1", wrongFields],
    ["bad-2", JSON.stringify({ mode: "throw", note: canary, values: [] })],
    ["good-3", '{"values":[2,3]}'],
    ["good-4", '{"values":[4]}'],
  ]) passed(job(app, ["request", id], input));

  missing("waiting queue");
  assert.deepEqual(waiting(), { ids: ["bad-1", "bad-2", "good-3", "good-4"], more: false });
  for (const args of [
    ["--id"],
    ["--id", ""],
    ["--id", "../escape"],
    ["--id", `${canary}/`],
    ["--id", "x".repeat(65)],
    ["--id", "good-3", "good-4"],
    ["--id=good-3"],
    ["good-3"],
  ]) failed(next(...args), JSON.stringify(args));
  assert.equal(existsSync(marker), false);

  const blocked = (id, ...args) => {
    const result = next(...args);
    failed(result, id);
    assert.equal(result.stdout, "");
    assert.ok(result.stderr.includes(`node first-job/worker.mjs status ${id}\n`), id);
    printed(job(app, ["status", id]), { id, status: "pending" });
  };
  blocked("bad-1");
  const saved = printed(next("--id", "good-3"), { id: "good-3", status: "succeeded" });
  assert.equal(JSON.parse(passed(job(app, ["result", "good-3"])).stdout).total, 5);
  printed(job(app, ["status", "good-4"]), { status: "pending" });
  blocked("bad-2", "--id", "bad-2");
  // Plain work-next still starts with the oldest request, whose input is unchanged.
  blocked("bad-1");
  printed(job(app, ["request", "bad-1"], wrongFields), { id: "bad-1", status: "pending" });

  rmSync(marker);
  assert.deepEqual(printed(next("--id", "good-3"), {}), saved);
  assert.deepEqual(waiting(), { ids: ["bad-1", "bad-2", "good-4"], more: false });
  assert.equal(existsSync(marker), false);
});

test("pending --after pages through a blocked backlog without running or changing anything", (t) => {
  const { app, marker } = makeApp(t);
  passed(init(app));
  const folder = join(app, "first-job");
  const database = join(folder, "requests.sqlite");
  const page = (ids, more, ...args) => {
    const result = passed(job(app, ["pending", ...args]));
    // Exact output also proves that no input or result is printed.
    assert.equal(result.stdout, JSON.stringify({ ids, more }) + "\n");
    assert.equal(result.stderr, "");
  };
  const rejects = (args, message) => {
    const result = job(app, ["pending", ...args]);
    failed(result, JSON.stringify(args));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, message);
  };

  const empty = readdirSync(folder).sort();
  page([], false);
  rejects(["--after", "report-1"], /No saved request has this ID/);
  assert.deepEqual(readdirSync(folder).sort(), empty);

  // Saved from report-45 down to report-1, so queue order is not name order.
  const names = Array.from({ length: 45 }, (_, index) => `report-${45 - index}`);
  for (const id of names) {
    const mode = id === names[0] ? "throw" : "add";
    passed(job(app, ["request", id], JSON.stringify({ mode, note: canary, values: [2, 3] })));
  }
  failed(job(app, ["work-next"]));
  page(names.slice(0, 20), true);

  // The last ID on the first page completes in another process before it is used.
  const boundary = names[19];
  printed(job(app, ["work-next", "--id", boundary]), { id: boundary, status: "succeeded" });
  rmSync(marker);
  const files = readdirSync(folder).sort();
  const bytes = readFileSync(database);

  page(names.slice(20, 40), true, "--after", boundary);
  page(names.slice(40), false, "--after", names[39]);
  page([], false, "--after", names[44]);
  page([...names.slice(0, 19), names[20]], true);

  rejects(["--after", "missing-9"], /No saved request has this ID/);
  for (const args of [
    ["--after"],
    ["--after", ""],
    ["--after", "../escape"],
    ["--after", `${canary}/`],
    ["--after", "x".repeat(65)],
    ["--after", boundary, "extra"],
    [`--after=${boundary}`],
    ["--id", boundary],
  ]) rejects(args, /pending \[--after ID\]/);

  assert.equal(existsSync(marker), false);
  assert.deepEqual(readdirSync(folder).sort(), files);
  assert.ok(readFileSync(database).equals(bytes));
});

test("a killed worker leaves the request pending and available to the next worker", async (t) => {
  const { app, marker } = makeApp(t);
  passed(init(app));
  passed(job(app, ["request", "demo-1"], JSON.stringify({ mode: "wait", values: [] })));
  for (let attempt = 0; attempt < 2; attempt++) {
    rmSync(marker, { force: true });
    const child = spawn(process.execPath, [worker, "work-next"], {
      cwd: app, env, stdio: "ignore",
    });
    const exited = once(child, "exit");
    try {
      const deadline = Date.now() + 30_000;
      while (!existsSync(marker)) {
        assert.ok(child.exitCode === null && child.signalCode === null, "worker exited before the import");
        assert.ok(Date.now() < deadline, "worker did not import the function");
        await sleep(20);
      }
      assert.equal(child.exitCode, null);
    } finally {
      try {
        child.kill("SIGKILL");
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
      }
      await exited;
    }
    assertPending(app);
  }
});

test("a changed entry blocks new IDs but keeps pending and completed receipts recoverable", t => {
  const { app, entry, marker } = makeApp(t);
  const original = readFileSync(entry);
  const input = JSON.stringify({ values: [2, 3], note: canary });
  const rejectNew = () => {
    const result = job(app, ["request", "new"], input);
    failed(result);
    assert.match(result.stderr, /No new request saved.*--name/);
  };
  passed(init(app));
  appendFileSync(entry, "// edited before the first request\n");
  rejectNew();
  assert(!existsSync(join(app, "first-job", "requests.sqlite")));
  assert(!existsSync(marker));

  writeFileSync(entry, original);
  passed(job(app, ["request", "done"], input));
  const receipt = printed(job(app, ["work-next"]), { status: "succeeded" });
  const pending = printed(job(app, ["request", "waiting"], input), { status: "pending" });
  for (const change of [() => appendFileSync(entry, "// revised\n"), () => rmSync(entry)]) {
    change();
    rejectNew();
    printed(job(app, ["request", "done"], input), receipt);
    printed(job(app, ["request", "waiting"], input), pending);
    failed(job(app, ["request", "done"], input + " "));
    assert.deepEqual(JSON.parse(passed(job(app, ["pending"])).stdout).ids, ["waiting"]);
  }
  assert.equal(readFileSync(marker, "utf8"), "imported\n");
  writeFileSync(entry, original);
  printed(job(app, ["work-next"]), { id: "waiting", status: "succeeded" });
});

test("a named worker runs the revised function in its own directory", async t => {
  const { app, entry, marker } = makeApp(t);
  const input = JSON.stringify({ values: [2, 3] });
  passed(init(app));
  passed(job(app, ["request", "same"], input));
  passed(job(app, ["work-next"]));
  writeFileSync(entry, readFileSync(entry, "utf8").replace("Résumé ✓", "revised"));

  const args = [command, "--init", "--from", "./src/report.ts#buildReport", "--name", "v2"];
  assert.match(passed(run(app, args)).stdout, /node first-job-v2\/worker\.mjs request/);
  const dir = join(app, "first-job-v2");
  const guide = readFileSync(join(dir, "README.md"), "utf8");
  assert.match(guide, /from "\.\/first-job-v2\/client\.mjs"/);
  assert.doesNotMatch(guide, /first-job\//);
  assert.ok(guide.includes("node first-job-v2/worker.mjs preview < sample.json"));
  const { requestJob, readJobStatus } = await import(pathToFileURL(join(dir, "client.mjs")));
  const queued = await requestJob("same", Buffer.from(input));
  assert.deepEqual(queued, { ok: true, receipt: { id: "same", status: "pending" } });
  failed(run(app, args)); // Never replace an existing queue.
  assert.deepEqual(await readJobStatus("same"), queued);
  assert.equal(readFileSync(marker, "utf8"), "imported\n");
  const next = (...args) => run(app, [join(dir, "worker.mjs"), ...args]);
  printed(run(app, [join(dir, "worker.mjs"), "preview"], { input }), { label: "revised", total: 5 });
  assert.deepEqual(await readJobStatus("same"), queued);
  printed(next("work-next"), { status: "succeeded" });
  printed(next("result", "same"), { label: "revised" });
  printed(job(app, ["result", "same"]), { label: "Résumé ✓" });

  const invalid = await requestJob("bad", Buffer.from('{"mode":"throw"}'));
  assert.equal(invalid.ok, true);
  const error = next("work-next");
  failed(error);
  assert.match(error.stderr, /node first-job-v2\/worker\.mjs status bad/);
});

test("names are short labels and only apply to function workers", t => {
  const { app } = makeApp(t);
  for (const name of ["", "-draft", "a/b", "Two Words", "a".repeat(33)]) {
    failed(run(app, [command, "--init", "--from", "./src/report.ts#buildReport", "--name", name]));
  }
  failed(run(app, [command, "--init", "--name", "v2"]));
  assert.deepEqual(readdirSync(app).sort(), ["package.json", "src"]);
});

test("changing the entry after a request prevents its execution", (t) => {
  const { app, marker, entry } = makeApp(t);
  passed(init(app));
  passed(job(app, ["request", "demo-1"], JSON.stringify({ note: canary, values: [2, 3] })));
  appendFileSync(entry, "// changed after the request\n");
  failed(job(app, ["work-next"]));
  assert.equal(existsSync(marker), false);
  assertPending(app);
});

test("two workers can overlap but only one result is kept", async (t) => {
  const { app, entry } = makeApp(t, "mjs");
  writeFileSync(entry, `
    export function buildReport() {
      return new Promise(resolve => {
        process.once("message", resolve);
        process.send("started");
      });
    }
  `);
  passed(init(app, "./src/report.mjs#buildReport"));
  printed(job(app, ["request", "demo-1"], "{}"), { status: "pending" });

  const start = () => {
    const child = spawn(process.execPath, [worker, "work-next"], {
      cwd: app, env, stdio: ["ignore", "ignore", "ignore", "ipc"], timeout: 15_000,
    });
    const ended = once(child, "exit");
    const ready = Promise.race([once(child, "message"), ended]);
    t.after(() => { if (child.exitCode === null) child.kill(); });
    return { child, ready, ended };
  };
  const first = start();
  const second = start();
  for (const { ready } of [first, second]) assert.equal((await ready)[0], "started");
  first.child.send({ rows: 12 });
  assert.deepEqual(await first.ended, [0, null]);
  second.child.send({ rows: 13 });
  assert.deepEqual(await second.ended, [1, null]);
  assert.equal(passed(job(app, ["result", "demo-1"])).stdout, '{"rows":12}\n');
  printed(job(app, ["work-next"]), { status: "idle" });
});

test("unsupported or oversized results leave the original request pending", (t) => {
  for (const value of ["undefined", "NaN", "1n", "new Map()", "'x'.repeat(262144)"]) {
    const { app, entry } = makeApp(t, "mjs");
    writeFileSync(entry, "export const buildReport = () => " + value + ";");
    passed(init(app, "./src/report.mjs#buildReport"));
    passed(job(app, ["request", "demo-1"], "{}"));
    failed(job(app, ["work-next"]), value);
    assertPending(app);
  }
});
