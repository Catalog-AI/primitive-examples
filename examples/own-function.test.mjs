// Node 24.20+ on the 24.x line. Black-box checks for --init --from FILE#EXPORT.
// Every file is synthetic and lives in a new temporary directory.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const command = fileURLToPath(new URL("./first-worker.mjs", import.meta.url));
const worker = join("first-job", "worker.mjs");
const canary = "sample-value-must-not-appear";
const windows = process.platform === "win32";
const env = { [windows ? "TEMP" : "TMPDIR"]: tmpdir() };

// The only side effect is one line in the marker file on each import.
// The input alone decides whether the function returns, throws or waits.
function source(marker, extension) {
  const typed = extension === "ts";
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

function makeApp(t, extension = "ts") {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "own function ")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const app = join(root, "my app");
  const marker = join(root, "imports.log");
  const entry = join(app, "src", `report.${extension}`);
  mkdirSync(join(app, "src"), { recursive: true });
  writeFileSync(join(app, "package.json"), JSON.stringify({ private: true, type: "module" }));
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

for (const extension of ["ts", "mjs"]) {
  test(`a .${extension} function is imported only by work-next and its output is saved`, (t) => {
    const { root, app, marker, entry } = makeApp(t, extension);
    const files = () => readdirSync(root, { recursive: true })
      .filter((name) => !(name + sep).startsWith(join("my app", "first-job") + sep)).sort();
    const before = files();
    const original = readFileSync(entry);
    passed(init(app, `./src/report.${extension}#buildReport`));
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

test("init rejects unsafe or unusable entries without importing or creating anything", (t) => {
  const { root, app, marker, entry } = makeApp(t);
  const outside = join(root, "outside.mjs");
  writeFileSync(outside, source(marker, "mjs"));
  writeFileSync(join(app, "src", "report.js"), source(marker, "mjs"));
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
