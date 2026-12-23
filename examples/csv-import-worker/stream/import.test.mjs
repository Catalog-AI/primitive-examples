import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, copyFileSync, mkdirSync, mkdtempSync, openSync, readSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("resume by record and replay a batch committed before its checkpoint", t => {
  // Stay beneath stream/ to use the optional parser only in this test fixture.
  const cwd = mkdtempSync(join(import.meta.dirname, ".trial-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, "stream"));
  for (const name of ["../app.mjs", "../invoices.mjs", "import.mjs", "sample.mjs"]) {
    copyFileSync(new URL(name, import.meta.url), join(cwd, "stream", name));
  }
  function run(args, exit = 0) {
    const result = spawnSync(process.execPath, args, { cwd, env: {}, encoding: "utf8", timeout: 30_000 });
    assert.ifError(result.error);
    assert.equal(result.status, exit, result.stderr);
    return exit ? result.stderr : result.stdout;
  }
  const cli = fileURLToPath(new URL("../../first-worker.mjs", import.meta.url));
  run([cli, "--init", "--from", "./invoices.mjs#parseInvoices"]);
  run(["stream/sample.mjs"]);
  const file = join(cwd, "stream/demo.csv");
  const size = statSync(file).size;
  assert(size > 128 * 1024);
  const job = (command, ...flags) => JSON.parse(run(["stream/import.mjs", command, "demo", ...flags]));
  assert.deepEqual(job("request"), { id: "demo", status: "pending", rows: 0, offset: 0, size });
  const first = job("work", "--once");
  assert.equal(first.rows, 500);
  assert.equal(first.status, "partial");
  assert.deepEqual(job("status"), first);

  const fd = openSync(file, "r+");
  try {
    const next = Buffer.alloc(9);
    readSync(fd, next, 0, next.length, first.offset);
    assert.equal(next.toString(), '"WEB-501"');
    // Same length, changed prefix before the resume offset.
    writeSync(fd, "I", 0);
    assert.match(run(["stream/import.mjs", "work", "demo"], 1), /Snapshot changed/);
    assert.deepEqual(job("status"), first);
    writeSync(fd, "i", 0);
  } finally {
    closeSync(fd);
  }

  const progress = new DatabaseSync(join(cwd, "stream/progress.sqlite"));
  try {
    progress.exec("CREATE TRIGGER interrupt BEFORE UPDATE ON uploads BEGIN SELECT RAISE(ABORT,'stop'); END");
    run(["stream/import.mjs", "work", "demo"], 1);
    assert.deepEqual(job("status"), first);
    progress.exec("DROP TRIGGER interrupt");
  } finally {
    progress.close();
  }
  const db = new DatabaseSync(join(cwd, "billing.sqlite"), { readOnly: true });
  try {
    assert.equal(db.prepare("SELECT count(*) n FROM invoices").get().n, 1000);
    assert.equal(job("work", "--once").rows, 1000);
    const done = { id: "demo", status: "imported", rows: 1001, offset: size, size };
    assert.deepEqual(job("work"), done);
    assert.deepEqual(job("status"), done);
    assert.deepEqual(job("work"), done);
    assert.equal(db.prepare("SELECT count(*) n FROM imports").get().n, 3);
    let n = 0;
    for (const row of db.prepare("SELECT * FROM invoices ORDER BY rowid").iterate()) {
      assert.equal(row.invoice_id, `WEB-${++n}`);
      assert.equal(row.amount_cents, n);
    }
    assert.equal(n, 1001);
    writeFileSync(join(cwd, "stream/bad.csv"), 'invoice_id,amount_cents\n"X\nY",25\n');
    run(["stream/import.mjs", "request", "bad"]);
    assert.match(run(["stream/import.mjs", "work", "bad"], 1), /Invalid data record 1/);
    assert.equal(db.prepare("SELECT count(*) n FROM invoices").get().n, n);
  } finally {
    db.close();
  }
});
