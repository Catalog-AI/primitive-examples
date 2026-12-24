// Every submission goes through a freshly generated client and a separate Node process.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { hash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const cli = fileURLToPath(new URL("./first-worker.mjs", import.meta.url));
const unknown = { ok: false, outcome: "unknown" };
const invalid = { ok: false, outcome: "not_started" };
const conflict = { ok: false, outcome: "conflict" };
const input = Buffer.from('  {"values":[2, 3], "note":"São Paulo"}\n');

const succeeded = (id, json) =>
  ({ id, status: "succeeded", bytes: Buffer.byteLength(json), sha256: hash("sha256", json) });

async function fixture(t, body = "return values.reduce((a, b) => a + b, 0);") {
  const root = mkdtempSync(join(tmpdir(), "job app-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = (...args) => execFileSync(process.execPath, args, { cwd: root, timeout: 15_000, env: {} });
  writeFileSync(join(root, "package.json"), '{"type":"commonjs"}');
  writeFileSync(join(root, "sum.mts"), `
    import { appendFileSync } from "node:fs";
    appendFileSync(new URL("./imports", import.meta.url), "1");
    export function sum({ values }: { values: number[] }) {
      ${body}
    }`);
  async function install(name) {
    const dir = join(root, name ? `first-job-${name}` : "first-job");
    run(cli, "--init", "--from", "./sum.mts#sum", ...(name ? ["--name", name] : []));
    const client = await import(pathToFileURL(join(dir, "client.mjs")).href);
    const worker = join(dir, "worker.mjs");
    return {
      ...client, dir, worker, db: join(dir, "requests.sqlite"), imports: join(root, "imports"),
      command: (...args) => JSON.parse(run(worker, ...args)),
    };
  }
  return { ...await install(), install };
}

test("a request stores the original slice, a separate worker finishes it and a replay reuses the receipt", async t => {
  const app = await fixture(t);
  const pending = { ok: true, receipt: { id: "sample-1", status: "pending" } };
  const bytes = Buffer.concat([Buffer.from("prefix"), input, Buffer.from("suffix")]);
  const reply = app.requestJob("sample-1", bytes.subarray(6, 6 + input.length));
  bytes.fill(0);
  assert.deepEqual(await reply, pending);
  assert.deepEqual(await app.readJobStatus("sample-1"), pending);
  assert.deepEqual(await app.requestJob("sample-1", new Uint8Array(input)), pending);
  assert.deepEqual(await app.requestJob("sample-1", input.subarray(0, -1)), unknown);
  const db = new DatabaseSync(app.db, { readOnly: true });
  try {
    assert.deepEqual(db.prepare("SELECT input FROM requests").all().map(r => r.input), [input.toString()]);
  } finally {
    db.close();
  }
  assert(!existsSync(app.imports));
  const receipt = app.command("work-next", "--id", "sample-1");
  assert.deepEqual(receipt, { id: "sample-1", status: "succeeded", bytes: 1, sha256: hash("sha256", "5") });
  assert.deepEqual(await app.readJobStatus("sample-1"), { ok: true, receipt });
  assert.deepEqual(await app.requestJob("sample-1", input), { ok: true, receipt });
  assert.deepEqual(app.command("work-next"), { status: "idle" });
  assert.equal(readFileSync(app.imports, "utf8"), "1");
});

test("invalid arguments never start the child, missing status does not create a queue", async t => {
  const app = await fixture(t);
  assert.deepEqual(await app.readJobStatus("missing"), unknown);
  assert(!existsSync(app.db));
  writeFileSync(app.worker, 'import { writeFileSync } from "node:fs"; writeFileSync("started", "yes");');
  for (const id of [null, "", "bad id", "a/../b", "b".repeat(65)]) {
    assert.deepEqual(await app.requestJob(id, input), invalid);
    assert.deepEqual(await app.requestJobChecked(id, input), invalid);
    assert.deepEqual(await app.readJobStatusChecked(id, input), invalid);
    assert.deepEqual(await app.readJobStatus(id), invalid);
  }
  for (const body of [undefined, input.toString(), new Uint8Array(), Buffer.alloc(262145)]) {
    assert.deepEqual(await app.requestJob("demo", body), invalid);
    assert.deepEqual(await app.requestJobChecked("demo", body), invalid);
    assert.deepEqual(await app.readJobStatusChecked("demo", body), invalid);
  }
  for (const timeoutMs of [0, 1.2, -3, Infinity, 60001]) {
    assert.deepEqual(await app.requestJob("demo", input, { timeoutMs }), invalid);
  }
  assert(!existsSync(join(app.dir, "started")));
});

test("an interrupted reply is unknown even if the request was saved", async t => {
  const app = await fixture(t);
  const original = join(app.dir, "original.mjs");
  renameSync(app.worker, original);
  writeFileSync(app.worker, `
    import { execFileSync } from "node:child_process";
    execFileSync(process.execPath, ["original.mjs", ...process.argv.slice(2)], {
      stdio: ["inherit", "ignore", "ignore"], timeout: 5000,
    });
    process.exit(1);`);
  assert.deepEqual(await app.requestJob("lost", input), unknown);
  renameSync(original, app.worker);
  assert.deepEqual(app.command("pending"), { ids: ["lost"], more: false });
  assert.deepEqual(await app.requestJob("lost", input), { ok: true, receipt: { id: "lost", status: "pending" } });
  assert(!existsSync(app.imports));
});

test("timeouts, errors and malformed output never reach the caller as receipts", async t => {
  const app = await fixture(t);
  for (const script of [
    'throw Error("private detail")',
    'console.log("invalid output")',
    'console.log("x".repeat(16385))',
    'console.log(JSON.stringify({id:"other", status:"pending"}))',
    'console.log(JSON.stringify({id:"demo", status:"succeeded", sha256:"bad", bytes:1}))',
  ]) {
    writeFileSync(app.worker, script);
    assert.deepEqual(await app.readJobStatus("demo"), unknown);
  }
  writeFileSync(app.worker, 'setInterval(() => {}, 10000)');
  assert.deepEqual(await app.requestJob("demo", input, { timeoutMs: 300 }), unknown);
  writeFileSync(app.worker, 'console.log(JSON.stringify({id:"demo",status:"pending",extra:"private"}))');
  assert.deepEqual(await app.readJobStatus("demo"), { ok: true, receipt: { id: "demo", status: "pending" } });
});

test("a checked request reports changed bytes as a conflict and still recovers the original", async t => {
  const app = await fixture(t);
  const pending = { ok: true, receipt: { id: "sample-1", status: "pending" } };
  const reformatted = Buffer.from(JSON.stringify(JSON.parse(input.toString())));
  const changed = Buffer.from('{"values":[9,9]}');
  const rejectsChanges = async () => {
    for (const body of [reformatted, changed]) {
      assert.deepEqual(await app.requestJobChecked("sample-1", body), conflict);
      assert.deepEqual(await app.requestJob("sample-1", body), unknown);
    }
    // Input the worker can't accept is an ordinary failure, even for a saved ID.
    assert.deepEqual(await app.requestJobChecked("sample-1", Buffer.from('{"values":')), unknown);
  };

  const bytes = Buffer.from(input);
  const reply = app.requestJobChecked("sample-1", bytes);
  bytes.fill(0);
  assert.deepEqual(await reply, pending);
  await rejectsChanges();
  assert.deepEqual(await app.requestJobChecked("sample-1", input), pending);
  assert(!existsSync(app.imports));

  const receipt = app.command("work-next", "--id", "sample-1");
  assert.deepEqual(receipt, succeeded("sample-1", "5"));
  await rejectsChanges();
  assert.deepEqual(await app.requestJobChecked("sample-1", input), { ok: true, receipt });
  assert.deepEqual(await app.requestJob("sample-1", input), { ok: true, receipt });
  assert.deepEqual(await app.readJobResult(receipt), { ok: true, value: 5 });

  // The original command keeps its error and exit code. The new reply holds only the ID.
  const submit = (action) => spawnSync(process.execPath, [app.worker, action, "sample-1"],
    { input: changed, encoding: "utf8", env: {}, timeout: 15_000 });
  const original = submit("request");
  assert.equal(original.status, 1);
  assert.equal(original.stdout, "");
  assert.match(original.stderr, /This ID already belongs to another request\. Check the saved result first\./);
  const checked = submit("request-checked");
  assert.equal(checked.status, 0);
  assert.equal(checked.stdout, '{"id":"sample-1","status":"conflict"}\n');

  const db = new DatabaseSync(app.db, { readOnly: true });
  try {
    const rows = db.prepare("SELECT id, input, result FROM requests").all().map(row => ({ ...row }));
    assert.deepEqual(rows, [{ id: "sample-1", input: input.toString(), result: "5" }]);
  } finally {
    db.close();
  }
  assert.equal(readFileSync(app.imports, "utf8"), "1");
});

test("a checked request separates a changed definition from a changed entry file", async t => {
  const app = await fixture(t);
  const pending = { ok: true, receipt: { id: "sample-1", status: "pending" } };
  assert.deepEqual(await app.requestJobChecked("sample-1", input), pending);

  const definition = join(app.dir, "job.json");
  const reviewed = readFileSync(definition);
  writeFileSync(definition, JSON.stringify({ ...JSON.parse(reviewed.toString()), sha256: "0".repeat(64) }));
  assert.deepEqual(await app.requestJobChecked("sample-1", input), conflict);
  assert.deepEqual(await app.requestJobChecked("new-1", input), unknown);
  writeFileSync(definition, reviewed);
  assert.deepEqual(await app.requestJobChecked("sample-1", input), pending);

  // The definition still matches here, so the original request recovers. New IDs do not start.
  writeFileSync(join(app.dir, "..", "sum.mts"), "export function sum() { return 0; }");
  assert.deepEqual(await app.requestJobChecked("sample-1", input), pending);
  assert.deepEqual(await app.requestJobChecked("sample-1", Buffer.from('{"values":[9]}')), conflict);
  assert.deepEqual(await app.requestJobChecked("new-1", input), unknown);
  assert.deepEqual(app.command("pending"), { ids: ["sample-1"], more: false });
  assert(!existsSync(app.imports));
});

test("an older, missing, malformed or failed worker never implies a conflict", async t => {
  const app = await fixture(t);
  const changed = Buffer.from('{"values":[9,9]}');
  const pending = { ok: true, receipt: { id: "demo", status: "pending" } };
  assert.deepEqual(await app.requestJob("demo", input), pending);

  // Remove the new action from the generated worker. It then rejects it like an older one.
  const current = readFileSync(app.worker, "utf8");
  const older = current.replaceAll('"request-checked"', '"unsupported"');
  assert.notEqual(older, current);
  writeFileSync(app.worker, older);
  assert.deepEqual(await app.requestJobChecked("demo", changed), unknown);
  assert.deepEqual(await app.requestJobChecked("demo", input), unknown);
  assert.deepEqual(await app.requestJob("demo", input), pending);

  rmSync(app.worker);
  assert.deepEqual(await app.requestJobChecked("demo", changed), unknown);

  // Drain stdin first so that a broken pipe can't hide how the client reads each reply.
  const print = (output, after = "") => writeFileSync(app.worker, `
    for await (const chunk of process.stdin);
    process.stdout.write(${JSON.stringify(output)});
    ${after}`);
  const line = '{"id":"demo","status":"conflict"}\n';
  print(line);
  assert.deepEqual(await app.requestJobChecked("demo", changed), conflict);
  assert.deepEqual(await app.requestJob("demo", changed), unknown);
  for (const output of [
    "", "conflict\n", line.trimEnd(), `log\n${line}`, line + line,
    '{"status":"conflict"}\n', '{"id":"other","status":"conflict"}\n',
    '{"id":"demo","status":"conflict","input":"private"}\n', '{"id":"demo","status":"conflict"\n',
  ]) {
    print(output);
    assert.deepEqual(await app.requestJobChecked("demo", changed), unknown);
  }
  for (const after of ["process.exitCode = 1;", 'process.kill(process.pid, "SIGKILL");']) {
    print(line, after);
    assert.deepEqual(await app.requestJobChecked("demo", changed), unknown);
  }
  print("", 'console.error("This ID already belongs to another request. Check the saved result first."); process.exitCode = 1;');
  assert.deepEqual(await app.requestJobChecked("demo", changed), unknown);
  print(line, "setInterval(() => {}, 10000);");
  assert.deepEqual(await app.requestJobChecked("demo", changed, { timeoutMs: 1000 }), unknown);

  writeFileSync(app.worker, current);
  assert.deepEqual(await app.requestJobChecked("demo", changed), conflict);
  assert.deepEqual(await app.requestJobChecked("demo", input), pending);
  assert(!existsSync(app.imports));
});

// Capture the file names too, so a leftover SQLite sidecar counts as a change.
function snapshot(app) {
  const files = readdirSync(app.dir).sort();
  const sha256 = hash("sha256", readFileSync(app.db));
  const db = new DatabaseSync(app.db, { readOnly: true });
  try {
    return { files, sha256, rows: db.prepare("SELECT * FROM requests").all().map(row => ({ ...row })) };
  } finally {
    db.close();
  }
}

test("a checked status never creates or initializes a queue", async t => {
  const app = await fixture(t);
  const files = readdirSync(app.dir).sort();
  assert.deepEqual(await app.readJobStatusChecked("sample-1", input), unknown);
  assert.deepEqual(readdirSync(app.dir).sort(), files);

  // SQLite treats an empty file as a valid database. A writable open could add the table.
  writeFileSync(app.db, "");
  assert.deepEqual(await app.readJobStatusChecked("sample-1", input), unknown);
  assert.equal(readFileSync(app.db).length, 0);
  assert(!existsSync(app.imports));
});

test("a checked status confirms the exact input and definition without changing the queue", async t => {
  const app = await fixture(t);
  const pending = { ok: true, receipt: { id: "sample-1", status: "pending" } };
  const reformatted = Buffer.from(JSON.stringify(JSON.parse(input.toString())));
  assert.deepEqual(await app.requestJobChecked("sample-1", input), pending);
  const before = snapshot(app);

  const bytes = Buffer.from(input);
  const reply = app.readJobStatusChecked("sample-1", bytes);
  bytes.fill(0);
  assert.deepEqual(await reply, pending);
  assert.deepEqual(await app.readJobStatusChecked("sample-1", reformatted), conflict);
  assert.deepEqual(await app.readJobStatusChecked("missing", input), unknown);

  const confirm = (id, body) => {
    const { status, stdout } = spawnSync(process.execPath, [app.worker, "confirm", id],
      { input: body, encoding: "utf8", env: {}, timeout: 15_000 });
    return { status, stdout };
  };
  assert.deepEqual(confirm("sample-1", input), { status: 0, stdout: '{"id":"sample-1","status":"pending"}\n' });
  assert.deepEqual(confirm("sample-1", reformatted), { status: 0, stdout: '{"id":"sample-1","status":"conflict"}\n' });
  assert.deepEqual(confirm("missing", input), { status: 1, stdout: "" });

  const definition = join(app.dir, "job.json");
  const reviewed = readFileSync(definition);
  writeFileSync(definition, JSON.stringify({ ...JSON.parse(reviewed.toString()), sha256: "0".repeat(64) }));
  assert.deepEqual(await app.readJobStatusChecked("sample-1", input), conflict);
  writeFileSync(definition, reviewed);

  assert.deepEqual(snapshot(app), before);
  assert(!existsSync(app.imports));
});

test("a partial restore cannot confirm a saved request or a conflict", async t => {
  const app = await fixture(t);
  await app.requestJob("source", input);
  const db = new DatabaseSync(app.db);
  try {
    // A copied table can lose constraints along with part of the data.
    db.exec(`ALTER TABLE requests RENAME TO original;
      CREATE TABLE requests AS SELECT * FROM original;
      INSERT INTO requests SELECT * FROM original;
      INSERT INTO requests SELECT 'lost', '{}', input, NULL, NULL FROM original;
      INSERT INTO requests SELECT 'bad-spec', json_set(binding, '$.spec', '???'), input, NULL, NULL FROM original;
      INSERT INTO requests SELECT 'partial', binding, input, NULL, 'orphan' FROM original;`);
  } finally {
    db.close();
  }
  const before = snapshot(app);
  for (const id of ["source", "lost", "bad-spec", "partial"]) {
    assert.deepEqual(await app.readJobStatusChecked(id, input), unknown);
  }
  assert.deepEqual(snapshot(app), before);
  assert(!existsSync(app.imports));
});

test("a checked status recovers a completed job after its source moves", async t => {
  const app = await fixture(t);
  await app.requestJobChecked("sample-1", input);
  const receipt = app.command("work-next");
  assert.deepEqual(receipt, succeeded("sample-1", "5"));
  const source = join(app.dir, "..", "sum.mts");
  renameSync(source, `${source}.moved`);
  const before = snapshot(app);

  const reply = await app.readJobStatusChecked("sample-1", input);
  assert.deepEqual(reply, { ok: true, receipt });
  assert.deepEqual(await app.readJobResult(reply.receipt), { ok: true, value: 5 });
  assert.deepEqual(await app.readJobStatusChecked("sample-1", Buffer.from('{"values":[9,9]}')), conflict);
  assert.deepEqual(snapshot(app), before);
  assert.equal(readFileSync(app.imports, "utf8"), "1");

  // The request still matches, but its result no longer matches the saved digest.
  const db = new DatabaseSync(app.db);
  try {
    db.prepare("UPDATE requests SET result = ?").run("6");
  } finally {
    db.close();
  }
  assert.deepEqual(await app.readJobStatusChecked("sample-1", input), unknown);
});

test("a saved result keeps its exact JSON value without running the job again", async t => {
  const largest = "é".repeat(131071); // 262144 bytes with its quotes.
  const values = [false, null, 0, "", "São Paulo 東京 🎉\n", { b: [1, { "é": null }], a: "x" }, largest];
  const app = await fixture(t, `return ${JSON.stringify(values)}[values[0]];`);
  for (const [i, value] of values.entries()) {
    const id = `value-${i}`;
    await app.requestJob(id, Buffer.from(JSON.stringify({ values: [i] })));
    const receipt = app.command("work-next", "--id", id);
    assert.deepEqual(receipt, succeeded(id, JSON.stringify(value)));
    const reply = app.readJobResult(receipt);
    Object.assign(receipt, { id: "other", status: "pending", bytes: 1, sha256: "" });
    assert.deepEqual(await reply, { ok: true, value });
  }
  assert.equal(readFileSync(app.imports, "utf8"), "1".repeat(values.length));
});

test("a result must exist and match the original receipt", async t => {
  const app = await fixture(t);
  const receipt = succeeded("sample-1", "5");
  assert.deepEqual(await app.readJobResult(receipt), unknown);
  assert(!existsSync(app.db));
  await app.requestJob("sample-1", input);
  assert.deepEqual(await app.readJobResult(receipt), unknown);
  assert(!existsSync(app.imports));
  assert.deepEqual(app.command("work-next"), receipt);
  for (const change of [{ id: "missing" }, { bytes: 2 }, { sha256: hash("sha256", "6") }]) {
    assert.deepEqual(await app.readJobResult({ ...receipt, ...change }), unknown);
  }
  assert.deepEqual(await app.readJobResult(receipt), { ok: true, value: 5 });
  // The worker accepts a changed row with a matching digest. The original receipt doesn't.
  const db = new DatabaseSync(app.db);
  try {
    db.prepare("UPDATE requests SET result = ?, sha256 = ?").run("6", hash("sha256", "6"));
  } finally {
    db.close();
  }
  assert.equal(app.command("result", "sample-1"), 6);
  assert.deepEqual(await app.readJobResult(receipt), unknown);
});

test("a named queue reads its own result when another queue has the same ID", async t => {
  const app = await fixture(t);
  const other = await app.install("archive");
  await app.requestJob("daily", input);
  await other.requestJob("daily", Buffer.from('{"values":[3,3]}'));
  const first = app.command("work-next");
  const second = other.command("work-next");
  assert.deepEqual(await app.readJobResult(second), unknown);
  assert.deepEqual(await other.readJobResult(first), unknown);
  assert.deepEqual(await app.readJobResult(first), { ok: true, value: 5 });
  assert.deepEqual(await other.readJobResult(second), { ok: true, value: 6 });
  assert.equal(readFileSync(app.imports, "utf8"), "11");
});

test("an invalid receipt or option never starts a child", async t => {
  const app = await fixture(t);
  writeFileSync(app.worker, `import { writeFileSync } from "node:fs";
    writeFileSync(new URL("./started", import.meta.url), "yes");`);
  const receipt = succeeded("demo", "5");
  const throws = (key) => ({ get [key]() { throw Error("private detail"); } });
  for (const value of [
    undefined, null, "demo", {}, throws("id"), { id: "demo", status: "pending" },
    { ...receipt, id: "bad id" }, { ...receipt, status: "failed" },
    ...[0, 1.5, "1", 262145].map(bytes => ({ ...receipt, bytes })),
    ...[undefined, "bad", receipt.sha256.toUpperCase()].map(sha256 => ({ ...receipt, sha256 })),
  ]) {
    assert.deepEqual(await app.readJobResult(value), invalid);
  }
  for (const options of [{ timeoutMs: 0 }, { timeoutMs: 60001 }, { timeoutMs: "300" }, throws("timeoutMs")]) {
    assert.deepEqual(await app.requestJob("demo", input, options), invalid);
    assert.deepEqual(await app.requestJobChecked("demo", input, options), invalid);
    assert.deepEqual(await app.readJobStatusChecked("demo", input, options), invalid);
    assert.deepEqual(await app.readJobStatus("demo", options), invalid);
    assert.deepEqual(await app.readJobResult(receipt, options), invalid);
  }
  assert(!existsSync(join(app.dir, "started")));
});

test("forged, malformed, oversized or late results never reach the caller", async t => {
  const app = await fixture(t);
  const receipt = succeeded("demo", "5");
  const print = (output, after = "") => writeFileSync(app.worker,
    `process.stdout.write(Buffer.from("${Buffer.from(output).toString("base64")}", "base64"));${after}`);
  print("5\n");
  assert.deepEqual(await app.readJobResult(receipt), { ok: true, value: 5 });
  for (const output of ["", "5", "6\n", " 5\n", "5\r\n", "5\n\n", "log\n5\n", "x".repeat(262146)]) {
    print(output);
    assert.deepEqual(await app.readJobResult(receipt), unknown);
  }
  // These bytes match their receipt but aren't the compact UTF-8 JSON the worker prints.
  for (const json of ['{"a":', "undefined", "5 ", "\ufeff5", Buffer.from([0x22, 0xff, 0x22])]) {
    print(Buffer.concat([Buffer.from(json), Buffer.from("\n")]));
    assert.deepEqual(await app.readJobResult(succeeded("demo", json)), unknown);
  }
  print("5\n", 'console.error("private detail"); process.exitCode = 1;');
  assert.deepEqual(await app.readJobResult(receipt), unknown);
  print("5\n", "setInterval(() => {}, 10000);");
  assert.deepEqual(await app.readJobResult(receipt, { timeoutMs: 300 }), unknown);
});
