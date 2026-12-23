// Every submission goes through a freshly generated client and a separate Node process.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { hash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const cli = fileURLToPath(new URL("./first-worker.mjs", import.meta.url));
const unknown = { ok: false, outcome: "unknown" };
const invalid = { ok: false, outcome: "not_started" };
const input = Buffer.from('  {"values":[2, 3], "note":"São Paulo"}\n');

async function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "job app-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "first-job");
  const run = (...args) => execFileSync(process.execPath, args, { cwd: root, timeout: 15_000, env: {} });
  writeFileSync(join(root, "package.json"), '{"type":"commonjs"}');
  writeFileSync(join(root, "sum.mts"), `
    import { appendFileSync } from "node:fs";
    appendFileSync(new URL("./imports", import.meta.url), "1");
    export function sum({ values }: { values: number[] }) {
      return values.reduce((a, b) => a + b, 0);
    }`);
  run(cli, "--init", "--from", "./sum.mts#sum");
  const client = await import(pathToFileURL(join(dir, "client.mjs")).href);
  return {
    ...client, dir, db: join(dir, "requests.sqlite"), worker: join(dir, "worker.mjs"),
    imports: join(root, "imports"), command: (...args) => JSON.parse(run("first-job/worker.mjs", ...args)),
  };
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
    assert.deepEqual(await app.readJobStatus(id), invalid);
  }
  for (const body of [undefined, input.toString(), new Uint8Array(), Buffer.alloc(262145)]) {
    assert.deepEqual(await app.requestJob("demo", body), invalid);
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
