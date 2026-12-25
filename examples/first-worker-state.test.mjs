// Each test runs the real CLI in a fresh directory. Moving state/ into a new
// code directory stands in for a volume. These tests don't start Docker.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { hash } from "node:crypto";
import { once } from "node:events";
import { appendFileSync, chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, mkdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const command = fileURLToPath(new URL("./first-worker.mjs", import.meta.url));
const flag = "--separate-state";
const from = ["--from", "./job.mjs#total"];
const input = "[50,75,125]";
const output = '{"count":3,"total":250}\n';
const posixOnly = { skip: process.platform === "win32", timeout: 120_000 };

function tempApp(t) {
  const app = mkdtempSync(join(tmpdir(), "worker state "));
  t.after(() => rmSync(app, { recursive: true, force: true }));
  const source = "export const total = (n) => ({ count: n.length, total: n.reduce((a, b) => a + b, 0) });\n";
  writeFileSync(join(app, "job.mjs"), source);
  writeFileSync(join(app, "other.mjs"), source + "// A different entry.\n");
  return app;
}

const node = (cwd, args, stdin) =>
  spawnSync(process.execPath, args, { cwd, input: stdin, env: {}, encoding: "utf8", timeout: 30_000 });

function ok(result) {
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

const install = (cwd, ...args) => ok(node(cwd, [command, "--init", ...args]));
const work = (app, directory, ...args) =>
  node(app, [join(directory, "worker.mjs"), ...args], (args[0].startsWith("request") || args[0] === "confirm") ? input : undefined);

function prepare(app, directory = "first-job") {
  const out = JSON.parse(ok(work(app, directory, "prepare-state")));
  assert.deepEqual(out, { status: "prepared" });
}

function savedRows(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return db.prepare("SELECT * FROM requests ORDER BY rowid").all().map((row) => ({ ...row }));
  } finally {
    db.close();
  }
}

// Every command that opens the queue must fail, including a request with a new ID.
function refusesAll(app, directory, reason) {
  for (const args of [["request", "new-1"], ["request-checked", "new-2"], ["work-next"],
    ["work-next", "--id", "demo-1"], ["pending"], ["summary"], ["status", "demo-1"], ["result", "demo-1"]]) {
    const result = work(app, directory, ...args);
    assert.equal(result.status, 1, args.join(" "));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, reason);
  }
}

// Run the generated supervisor until it completes one request, then stop it.
async function serveOne(t, app, directory) {
  const child = spawn(process.execPath, [join(directory, "worker.mjs"), "serve"], {
    cwd: app, env: {}, stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => child.kill("SIGKILL"));
  let log = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8").on("data", (chunk) => {
      log += chunk;
      if (!child.killed && log.includes("Completed 1.")) child.kill("SIGTERM");
    });
  }
  const [code] = await once(child, "close");
  assert.equal(code, 0, log);
  assert.match(log, /Stopped after 1 completed\.\n$/);
}

for (const [label, args, project, directory] of [
  ["ordinary", from, ".", "first-job"],
  ["named", [...from, "--name", "v2"], ".", "first-job-v2"],
  ["example", ["--example"], "invoice-worker", "first-job"],
]) {
  test(`${label}: new code picks up a pending request after its caller is gone`, posixOnly, async (t) => {
    const cwd = tempApp(t);
    const app = join(cwd, project);
    const job = join(app, directory);
    const state = join(job, "state");
    const db = join(state, "requests.sqlite");
    assert.ok(install(cwd, ...args, flag).includes(`${directory}/state`));
    const guide = readFileSync(join(job, "README.md"), "utf8");
    assert.ok(guide.includes(`node ${directory}/worker.mjs prepare-state`));
    assert.ok(guide.includes("`**/*.sqlite*`"));
    assert.equal(statSync(state).mode & 0o777, 0o700);
    assert.equal(JSON.parse(readFileSync(join(job, "job.json"), "utf8")).state, "separate");

    assert.equal(existsSync(db), false);
    assert.equal(work(app, directory, "confirm", "demo-1").status, 1);
    assert.equal(existsSync(db), false);
    prepare(app, directory);
    assert.equal(work(app, directory, "confirm", "demo-1").status, 1);
    assert.deepEqual(savedRows(db), []);

    // The caller uses the generated client, then dies without any cleanup.
    const caller = node(app, ["--input-type=module", "-e", `
      import { writeSync } from "node:fs";
      import { requestJob } from "./${directory}/client.mjs";
      writeSync(1, JSON.stringify(await requestJob("demo-1", Buffer.from("${input}"))));
      process.kill(process.pid, "SIGKILL");`]);
    assert.equal(caller.signal, "SIGKILL", caller.stderr);
    assert.throws(() => process.kill(caller.pid, 0), { code: "ESRCH" });
    assert.deepEqual(JSON.parse(caller.stdout), { ok: true, receipt: { id: "demo-1", status: "pending" } });
    const [before] = savedRows(db);
    assert.equal(before.result, null);

    // Delete the old code, generate it again and put back only the state folder.
    appendFileSync(join(job, "worker.mjs"), "// stale worker\n");
    const volume = join(cwd, "volume");
    renameSync(state, volume);
    rmSync(project === "." ? job : app, { recursive: true });
    install(cwd, ...args, flag);
    rmSync(state, { recursive: true });
    renameSync(volume, state);
    assert.doesNotMatch(readFileSync(join(job, "worker.mjs"), "utf8"), /stale worker/);

    assert.deepEqual(JSON.parse(ok(work(app, directory, "confirm", "demo-1"))),
      { id: "demo-1", status: "pending" });
    const mismatch = node(app, [join(directory, "worker.mjs"), "confirm", "demo-1"], input + "\n");
    assert.deepEqual(JSON.parse(ok(mismatch)), { id: "demo-1", status: "conflict" });
    assert.deepEqual(savedRows(db), [before]);
    await serveOne(t, app, directory);
    const rows = savedRows(db);
    assert.equal(rows.length, 1);
    assert.deepEqual({ ...rows[0], result: null, sha256: null }, before);
    assert.equal(ok(work(app, directory, "result", "demo-1")), output);
    assert.equal(JSON.parse(ok(work(app, directory, "request", "demo-1"))).status, "succeeded");
    const reader = ok(node(app, ["--input-type=module", "-e", `
      import { readJobResult, readJobStatus } from "./${directory}/client.mjs";
      const { receipt } = await readJobStatus("demo-1");
      console.log(JSON.stringify((await readJobResult(receipt)).value));`]));
    assert.equal(reader, output);
    assert.equal(existsSync(join(job, "requests.sqlite")), false);
  });
}

test("a checked read refuses a restored row inconsistent with the volume", (t) => {
  const app = tempApp(t);
  install(app, "--from", "./job.mjs#total", flag);
  prepare(app);
  ok(work(app, "first-job", "request", "demo-1"));
  const path = join(app, "first-job", "state", "requests.sqlite");
  const db = new DatabaseSync(path);
  try {
    db.exec("UPDATE requests SET binding = json_set(binding, '$.spec', './other.mjs#total')");
  } finally {
    db.close();
  }
  const before = savedRows(path);
  const reply = work(app, "first-job", "confirm", "demo-1");
  assert.equal(reply.status, 1);
  assert.equal(reply.stdout, "");
  assert.deepEqual(savedRows(path), before);
});

test("the invoice route test uses fresh state and leaves the original queue intact", (t) => {
  const root = tempApp(t);
  install(root, "--example", flag);
  const app = join(root, "invoice-worker");
  prepare(app);
  ok(work(app, "first-job", "request", "demo-1"));
  const db = join(app, "first-job", "state", "requests.sqlite");
  const before = readFileSync(db);
  const result = spawnSync(process.execPath, ["--test", "route.test.mjs"], {
    cwd: app, env: { [process.platform === "win32" ? "TEMP" : "TMPDIR"]: tmpdir() },
    encoding: "utf8", timeout: 30_000,
  });
  assert.equal(result.status, 0, result.error?.message ?? result.stdout + result.stderr);
  assert.deepEqual(readFileSync(db), before);
});

test("following the printed revision command keeps a separate queue in state/", (t) => {
  const root = tempApp(t);
  const setup = install(root, "--example", flag);
  const app = join(root, "invoice-worker");
  prepare(app);
  ok(work(app, "first-job", "request", "old"));
  ok(work(app, "first-job", "work-next", "--id", "old"));
  appendFileSync(join(app, "report.mts"), "\n// Revised entry.\n");

  const changed = work(app, "first-job", "request", "new");
  assert.equal(changed.status, 1);
  assert.match(changed.stderr, /--name LABEL --separate-state/);

  // Follow the command as printed. A missing flag silently allows a flat save.
  const instruction = setup.match(/inside invoice-worker with (--init --from [^\n]+)\.$/m);
  assert.ok(instruction, "Print the revision command with its working directory");
  const args = instruction[1].split(" ");
  ok(node(app, [command, ...args]));
  const occupied = node(app, [command, ...args]);
  assert.equal(occupied.status, 1);
  assert.match(occupied.stderr, /original queue.*--name LABEL --separate-state/);
  const directory = "first-job-v2";
  const before = work(app, directory, "request", "new");
  assert.equal(before.status, 1, before.stdout);
  assert.match(before.stderr, /prepare-state/);
  assert.equal(existsSync(join(app, directory, "requests.sqlite")), false);
  prepare(app, directory);
  ok(work(app, directory, "request", "new"));
  assert.equal(savedRows(join(app, directory, "state", "requests.sqlite"))[0].id, "new");
  assert.equal(ok(work(app, "first-job", "result", "old")), output);

  const guide = readFileSync(join(app, directory, "README.md"), "utf8");
  assert.match(guide, /--name v3 --separate-state/);
  assert.match(guide, /first-job-v3\/client\.mjs/);
});

test("the default layout has no marker or state folder", (t) => {
  const app = tempApp(t);
  assert.ok(!install(app, ...from).includes("first-job/state"));
  const job = join(app, "first-job");
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(job, "job.json"), "utf8"))), ["spec", "sha256"]);
  assert.equal(existsSync(join(job, "state")), false);
  ok(work(app, "first-job", "request", "demo-1"));
  assert.equal(savedRows(join(job, "requests.sqlite")).length, 1);
  // Counting saved requests has never needed job.json in this layout.
  rmSync(join(job, "job.json"));
  assert.deepEqual(JSON.parse(ok(work(app, "first-job", "summary"))), { pending: 1, completed: 0 });
});

test("misplaced flags write nothing", (t) => {
  const app = tempApp(t);
  const before = readdirSync(app);
  for (const args of [[flag], ["--json", flag], ["--help", flag], ["--init", flag],
    ["--init", flag, "--example"], ["--init", "--example", flag, flag], ["--init", "--from", flag],
    ["--init", ...from, flag, "--name", "v2"], ["--init", ...from, flag, "./elsewhere"]]) {
    const result = node(app, [command, ...args]);
    assert.equal(result.status, 2, args.join(" "));
    assert.match(result.stderr, /^Unexpected arguments/);
  }
  assert.deepEqual(readdirSync(app), before);
});

test("a missing, linked or non-directory state is refused", posixOnly, (t) => {
  const app = tempApp(t);
  install(app, ...from, flag);
  prepare(app);
  ok(work(app, "first-job", "request", "demo-1"));
  const state = join(app, "first-job", "state");
  const moved = join(app, "moved");
  renameSync(state, moved);
  const reason = /state folder is missing, a symbolic link or not a directory/;
  refusesAll(app, "first-job", reason);
  assert.equal(existsSync(state), false);
  symlinkSync(moved, state);
  refusesAll(app, "first-job", reason);
  rmSync(state);
  writeFileSync(state, "");
  refusesAll(app, "first-job", reason);
  assert.equal(savedRows(join(moved, "requests.sqlite")).length, 1);
  assert.equal(existsSync(join(app, "first-job", "requests.sqlite")), false);
});

test("mixed layouts, lone sidecars and linked databases are refused", posixOnly, (t) => {
  const app = tempApp(t);
  install(app, ...from, flag);
  const job = join(app, "first-job");
  const state = join(job, "state");
  const sidecars = ["-journal", "-wal", "-shm"].map((suffix) => "requests.sqlite" + suffix);
  for (const name of ["requests.sqlite", ...sidecars]) {
    writeFileSync(join(job, name), "keep");
    refusesAll(app, "first-job", /SQLite files beside worker\.mjs/);
    assert.equal(readFileSync(join(job, name), "utf8"), "keep");
    rmSync(join(job, name));
  }
  for (const name of sidecars) {
    writeFileSync(join(state, name), "keep");
    refusesAll(app, "first-job", /sidecar but no requests\.sqlite/);
    assert.equal(readFileSync(join(state, name), "utf8"), "keep");
    rmSync(join(state, name));
  }
  const outside = join(app, "outside.sqlite");
  symlinkSync(outside, join(state, "requests.sqlite"));
  refusesAll(app, "first-job", /only regular SQLite files/);
  assert.equal(existsSync(outside), false);
});

test("a changed or missing marker never opens the other layout", (t) => {
  const app = tempApp(t);
  install(app, ...from, flag);
  const job = join(app, "first-job");
  const file = join(job, "job.json");
  const { state, ...plain } = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(state, "separate");
  for (const value of ["../elsewhere", "", null, true]) {
    writeFileSync(file, JSON.stringify({ ...plain, state: value }));
    refusesAll(app, "first-job", /Unknown state setting/);
  }
  writeFileSync(file, JSON.stringify(plain));
  refusesAll(app, "first-job", /job\.json does not select it/);
  rmSync(file);
  const summary = work(app, "first-job", "summary");
  assert.equal(summary.status, 1);
  assert.match(summary.stderr, /job\.json does not select it/);
  assert.equal(existsSync(join(job, "requests.sqlite")), false);
  assert.deepEqual(readdirSync(join(job, "state")), [".gitignore"]);
});

test("a worker refuses state saved for another entry or by the default layout", (t) => {
  const app = tempApp(t);
  install(app, ...from, flag);
  install(app, "--from", "./other.mjs#total", "--name", "other", flag);
  prepare(app);
  ok(work(app, "first-job", "request", "demo-1"));
  const own = join(app, "first-job", "state");
  const wrong = join(app, "first-job-other", "state");
  rmSync(wrong, { recursive: true });
  renameSync(own, wrong);
  const before = savedRows(join(wrong, "requests.sqlite"));
  refusesAll(app, "first-job-other", /another job definition/);
  // A different queue cannot confirm even a previous request with the same ID.
  assert.equal(work(app, "first-job-other", "request-checked", "demo-1").status, 1);
  assert.deepEqual(savedRows(join(wrong, "requests.sqlite")), before);
  renameSync(wrong, own);
  assert.equal(JSON.parse(ok(work(app, "first-job", "work-next"))).id, "demo-1");

  // The same entry in the default layout has a different saved definition.
  install(app, ...from, "--name", "old");
  ok(work(app, "first-job-old", "request", "demo-1"));
  rmSync(join(own, "requests.sqlite"));
  renameSync(join(app, "first-job-old", "requests.sqlite"), join(own, "requests.sqlite"));
  refusesAll(app, "first-job", /another job definition/);
});

test("the worker writes only inside state, and Git ignores what it saves", posixOnly, (t) => {
  const app = tempApp(t);
  install(app, ...from, flag);
  const job = join(app, "first-job");
  const before = readdirSync(job);
  assert.equal(readFileSync(join(job, "state", ".gitignore"), "utf8"), "*\n!.gitignore\n");
  chmodSync(job, 0o500);
  try {
    prepare(app);
    ok(work(app, "first-job", "request", "demo-1"));
    ok(work(app, "first-job", "work-next"));
    assert.equal(ok(work(app, "first-job", "result", "demo-1")), output);
  } finally {
    chmodSync(job, 0o700);
  }
  assert.deepEqual(readdirSync(job), before);
  assert.deepEqual(readdirSync(join(job, "state")).sort(), [".gitignore", "requests.sqlite"]);
});

test("an unmounted or unprepared folder cannot start a second queue", (t) => {
  const app = tempApp(t);
  install(app, ...from, flag);
  const dir = "first-job";
  const state = join(app, dir, "state");
  const db = join(state, "requests.sqlite");
  refusesAll(app, dir, /No prepared queue/);
  assert.equal(existsSync(db), false);
  prepare(app);
  ok(work(app, dir, "request", "demo-1"));
  const before = readFileSync(db);
  assert.equal(work(app, dir, "prepare-state").status, 1);
  assert.deepEqual(readFileSync(db), before);
  renameSync(state, join(app, "volume"));
  mkdirSync(state);
  refusesAll(app, dir, /No prepared queue/);
  assert.equal(existsSync(db), false);
  assert.deepEqual(readFileSync(join(app, "volume", "requests.sqlite")), before);
});

test("two names for the same function cannot consume each other's requests", (t) => {
  const app = tempApp(t);
  for (const label of ["blue", "green"]) install(app, ...from, "--name", label, flag);
  const blue = "first-job-blue";
  const green = "first-job-green";
  prepare(app, blue);
  ok(work(app, blue, "request", "demo-1"));
  const source = join(app, blue, "state");
  const target = join(app, green, "state");
  rmSync(target, { recursive: true });
  renameSync(source, target);
  refusesAll(app, green, /another job definition/);
  assert.equal(work(app, green, "prepare-state").status, 1);
  renameSync(target, source);
  assert.deepEqual(JSON.parse(ok(work(app, blue, "summary"))), { pending: 1, completed: 0 });
});

test("prepare-state never converts the default layout", (t) => {
  const app = tempApp(t);
  install(app, ...from);
  const r = work(app, "first-job", "prepare-state");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /requires a worker generated with --separate-state/);
  assert.equal(existsSync(join(app, "first-job", "requests.sqlite")), false);
});

for (const layout of [[], [flag]]) {
  const label = layout[0] ?? "inline state";
  test(`result-checked returns only a matching completed result, ${label}`, (t) => {
    const app = tempApp(t);
    writeFileSync(join(app, "job.mjs"), "export const total = ([value]) => value;\n");
    install(app, ...from, ...layout);
    const job = join(app, "first-job");
    const folder = layout.length ? join(job, "state") : job;
    const path = join(folder, "requests.sqlite");
    const run = (stdin, ...args) => node(app, [join(job, "worker.mjs"), ...args], stdin);
    const snapshot = () => readdirSync(folder).filter((name) => name.startsWith("requests.sqlite"))
      .map((name) => [name, readFileSync(join(folder, name))]);
    // Without an expected value, the read must fail and reveal nothing.
    const read = (stdin, args, expected) => {
      const before = snapshot();
      const reply = run(stdin, "result-checked", ...args);
      if (expected === undefined) {
        assert.ok(reply.status > 0, `Expected a nonzero exit, got ${reply.status}`);
        assert.equal(reply.stdout, "");
        assert.doesNotMatch(reply.stderr, /PRIVATE/);
      } else assert.equal(ok(reply), expected + "\n");
      assert.deepEqual(snapshot(), before);
    };
    const original = '[false,"PRIVATE"]';
    read(original, ["no"]);
    if (layout.length) prepare(app);

    const report = '{"b":"PRIVATE é","a":[0]}';
    for (const [id, stdin, expected] of [
      ["no", original, "false"], ["none", '[null,"PRIVATE"]', "null"], ["report", `[${report}]`, report],
    ]) {
      ok(run(stdin, "request", id));
      read(stdin, [id]);
      ok(run(undefined, "work-next", "--id", id));
      read(stdin, [id], expected);
    }

    // Different bytes are refused even when they produce the same result.
    for (const stdin of ['[false, "PRIVATE"]', original + "\n", '[false,"PRIVATE"',
      Buffer.from('[false,"PRIVATE\xff"]', "latin1")]) read(stdin, ["no"]);
    for (const args of [["missing"], [], ["bad/PRIVATE"], ["no", "extra"]]) read(original, args);

    const saved = readFileSync(path);
    for (const change of [
      `result = '"PRIVATE"'`,
      `result = 'PRIVATE', sha256 = '${hash("sha256", "PRIVATE")}'`,
      "binding = json_set(binding, '$.spec', './other.mjs#total')",
      "binding = 'PRIVATE'",
    ]) {
      const db = new DatabaseSync(path);
      try { db.exec(`UPDATE requests SET ${change} WHERE id = 'no'`); } finally { db.close(); }
      read(original, ["no"]);
      writeFileSync(path, saved);
    }
    const file = join(job, "job.json");
    const config = readFileSync(file, "utf8");
    writeFileSync(file, JSON.stringify({ ...JSON.parse(config), sha256: "0".repeat(64) }));
    read(original, ["no"]);
    writeFileSync(file, config);

    // The saved result stays readable without the module.
    rmSync(join(app, "job.mjs"));
    for (let i = 0; i < 2; i++) read(original, ["no"], "false");
  });

  test("work-checked leaves a mismatched request alone, " + label, (t) => {
    const app = tempApp(t);
    const marker = join(app, "ran");
    const source = 'import { appendFileSync } from "node:fs";\n' +
      'appendFileSync(new URL("./ran", import.meta.url), "x");\n' +
      'export const total = values => values[0];\n';
    writeFileSync(join(app, "job.mjs"), source);
    install(app, ...from, ...layout);
    const folder = join(app, "first-job", layout.length ? "state" : "");
    const path = join(folder, "requests.sqlite");
    const run = (stdin, ...args) => node(app, [join(app, "first-job/worker.mjs"), ...args], stdin);
    const pick = (stdin, id = "today") => run(stdin, "work-checked", id);
    const refused = (r) => {
      assert.equal(r.status, 1);
      assert.equal(r.stdout, "");
      assert.doesNotMatch(r.stderr, /PRIVATE/);
      assert.equal(existsSync(marker), false);
    };
    refused(pick(input));
    assert.equal(existsSync(path), false);
    if (layout.length) prepare(app);
    ok(run(input, "request", "older"));
    ok(run(input, "request", "today"));
    const before = readFileSync(path);
    refused(pick(input, "absent"));
    refused(pick(input + "\n"));
    refused(pick('["PRIVATE"]'));
    refused(run(input, "work-checked"));
    refused(run(input, "work-checked", "today", "other"));
    assert.deepEqual(readFileSync(path), before);
    const receipt = JSON.parse(ok(pick(input)));
    assert.equal(receipt.status, "succeeded");
    assert.equal(receipt.id, "today");
    assert.equal(ok(run(input, "result-checked", "today")), "50\n");
    assert.deepEqual(JSON.parse(ok(pick(input))), receipt);
    assert.equal(readFileSync(marker, "utf8"), "x");
    assert.equal(JSON.parse(ok(run(undefined, "status", "older"))).status, "pending");
    assert.equal(pick(input + "\n").status, 1);
  });

  test("work-checked --timeout-ms runs only the exact saved bytes, " + label, posixOnly, (t) => {
    const app = tempApp(t);
    const marker = join(app, "imports");
    writeFileSync(join(app, "job.mjs"), `import { appendFileSync } from "node:fs";
appendFileSync(new URL("./imports", import.meta.url), "x");
export const total = (values) => values[0];
`);
    install(app, ...from, ...layout);
    const path = join(app, "first-job", layout.length ? "state" : "", "requests.sqlite");
    const run = (stdin, ...args) => node(app, [join("first-job", "worker.mjs"), ...args], stdin);
    // Stay below the helper's 30 seconds so the supervisor can stop its own child first.
    const pick = (stdin, id = "today", ms = "20000") => run(stdin, "work-checked", id, "--timeout-ms", ms);
    const imports = () => existsSync(marker) ? readFileSync(marker, "utf8") : "";
    const original = ' [50,\t75, 125, "PRIVATE"]\r\n';
    const compact = '[50,75,125,"PRIVATE"]';
    const older = '[7,"PRIVATE"]';

    assert.equal(pick(original).status, 1);
    assert.equal(existsSync(path), false);
    if (layout.length) prepare(app);
    ok(run(older, "request", "older"));
    ok(run(original, "request", "today"));
    const before = savedRows(path);
    assert.deepEqual(before.map((row) => row.input), [older, original]);

    const refused = (reply, reason) => {
      assert.equal(reply.status, 1, reason);
      assert.equal(reply.stdout, "", reason);
      assert.doesNotMatch(reply.stderr, /PRIVATE/, reason);
      assert.equal(imports(), "", reason);
      assert.deepEqual(savedRows(path), before, reason);
    };
    refused(pick(compact), "same JSON, different bytes");
    refused(pick(original.replace("\r\n", "\n")), "different newline");
    refused(pick(older), "an earlier request's input");
    refused(pick(original, "absent"), "unknown ID");
    for (const ms of ["0", "01", "1.5", "20000ms", "3600001"]) {
      refused(pick(original, "today", ms), `deadline ${ms}`);
    }
    refused(run(original, "work-checked", "today", "--timeout-ms", "1", "extra"), "extra argument");

    // The same arguments succeed with the saved bytes, so the refusals above are not usage errors.
    const receipt = JSON.parse(ok(pick(original)));
    assert.equal(receipt.id, "today");
    assert.equal(receipt.status, "succeeded");
    assert.deepEqual(JSON.parse(ok(run(undefined, "status", "today"))), receipt);
    assert.equal(ok(run(original, "result-checked", "today")), "50\n");
    assert.equal(imports(), "x");
    const after = savedRows(path);
    assert.deepEqual(after[0], before[0]);
    assert.deepEqual({ ...after[1], result: null, sha256: null }, before[1]);

    // A completed match starts no child, so both ends of the range are safe to try.
    for (const ms of ["1", "20000", "3600000"]) {
      assert.deepEqual(JSON.parse(ok(pick(original, "today", ms))), receipt);
    }
    const late = pick(compact);
    assert.equal(late.status, 1);
    assert.equal(late.stdout, "");
    assert.equal(imports(), "x");
    assert.deepEqual(savedRows(path), after);
  });

  test("work-checked --timeout-ms stops a blocked function and leaves it pending, " + label, posixOnly, (t) => {
    const app = tempApp(t);
    // Block the whole thread, so only killing a separate process can stop it early.
    // The block ends before the helper's 30 seconds, so a broken deadline leaves no lasting orphan.
    writeFileSync(join(app, "job.mjs"), `import { appendFileSync } from "node:fs";
export const total = () => {
  appendFileSync(new URL("./started", import.meta.url), process.pid + ";");
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20_000);
  return 1;
};
`);
    install(app, ...from, ...layout);
    const path = join(app, "first-job", layout.length ? "state" : "", "requests.sqlite");
    const run = (stdin, ...args) => node(app, [join("first-job", "worker.mjs"), ...args], stdin);
    const original = '["PRIVATE"]\n';
    if (layout.length) prepare(app);
    ok(run(input, "request", "older"));
    ok(run(original, "request", "today"));
    const before = savedRows(path);

    const reply = run(original, "work-checked", "today", "--timeout-ms", "5000");
    assert.equal(reply.status, 1, reply.stderr);
    assert.equal(reply.stdout, "");
    assert.match(reply.stderr, /time limit/);
    assert.doesNotMatch(reply.stderr, /PRIVATE/);
    // Exactly one call started, and its process is gone before the command returns.
    const started = readFileSync(join(app, "started"), "utf8");
    assert.match(started, /^\d+;$/);
    assert.throws(() => process.kill(Number.parseInt(started, 10), 0), { code: "ESRCH" });
    assert.deepEqual(savedRows(path), before);
    assert.deepEqual(JSON.parse(ok(run(original, "confirm", "today"))), { id: "today", status: "pending" });
  });
}
