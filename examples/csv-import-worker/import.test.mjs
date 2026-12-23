import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { parseInvoices } from "./invoices.mjs";

const csv = readFileSync(new URL("./invoices.csv", import.meta.url), "utf8");
const header = "invoice_id,amount_cents\n";

test("whole cents and distinct IDs in a bounded machine export", () => {
  assert.deepEqual(parseInvoices(header + "A,0\r\nB,15"), { rows: [["A", 0], ["B", 15]] });
  assert.deepEqual(parseInvoices(header + "A,5\nA,6"), { line: 3, error: "duplicate_invoice" });
  for (const row of ["A,1.2", "A,-1", "A,1,2", '"A",1', "A,1000000000"]) {
    assert.deepEqual(parseInvoices(header + row), { line: 2, error: "invalid_invoice" });
  }
  const full = Array.from({ length: 2000 }, (_, i) => `ITEM-${i},100\n`).join("");
  assert.equal(parseInvoices(header + full).rows.length, 2000);
  assert.equal(parseInvoices(header + full + "LAST,7").line, 2002);
});

test("a lost commit reply, bad final row and existing invoice never duplicate or partly import a batch", t => {
  const cwd = mkdtempSync(join(tmpdir(), "invoice import "));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const name of ["app.mjs", "invoices.mjs"]) copyFileSync(new URL(name, import.meta.url), join(cwd, name));
  function run(args, input, exit = 0) {
    const child = spawnSync(process.execPath, args, { cwd, input, env: {}, encoding: "utf8", timeout: 15_000 });
    assert.ifError(child.error);
    assert.equal(child.status, exit, child.stderr);
    return child.stdout;
  }
  const cli = fileURLToPath(new URL("../first-worker.mjs", import.meta.url));
  run([cli, "--init", "--from", "./invoices.mjs#parseInvoices"]);
  const app = (action, id, input, exit) => run(["app.mjs", action, id], input, exit);
  const work = id => run(["first-job/worker.mjs", "work-next", "--id", id]);
  const file = join(cwd, "billing.sqlite");

  app("request", "bad", header + "VALID,123\nPRIVATE,12.50\n");
  work("bad");
  const rejected = { id: "bad", status: "rejected", line: 3, error: "invalid_invoice" };
  assert.deepEqual(JSON.parse(app("apply", "bad", undefined, 1)), rejected);
  assert.deepEqual(JSON.parse(app("status", "bad", undefined, 1)), rejected);
  assert.equal(existsSync(file), false);

  app("request", "apr", csv); // Discard the first reply and recover in a fresh process.
  assert.deepEqual(JSON.parse(app("status", "apr")), { id: "apr", status: "pending" });
  app("apply", "apr", undefined, 1);
  work("apr");
  assert.deepEqual(JSON.parse(app("status", "apr")), { id: "apr", status: "validated", rows: 3 });
  assert.equal(existsSync(file), false);

  // Commit and exit before sending any acknowledgement.
  assert.equal(run(["--input-type=module", "-e",
    'import { applyImport } from "./app.mjs"; await applyImport("apr"); process.exit(42);',
  ], undefined, 42), "");
  const saved = { id: "apr", status: "imported", rows: 3 };
  assert.deepEqual(JSON.parse(app("status", "apr")), saved);
  assert.deepEqual(JSON.parse(app("request", "apr", csv)), saved);
  app("request", "apr", csv.replace("350", "351"), 1);
  work("apr");
  assert.deepEqual(JSON.parse(app("apply", "apr")), saved);

  // A late conflict must roll back both the first invoice and the new receipt.
  app("request", "other", header + "NEW,1\nINV-102,5\n");
  work("other");
  app("apply", "other", undefined, 1);
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    assert.deepEqual(db.prepare("SELECT id FROM imports").all().map(r => r.id), ["apr"]);
    assert.deepEqual(db.prepare("SELECT * FROM invoices ORDER BY invoice_id").all().map(r =>
      [r.invoice_id, r.amount_cents, r.batch]), [
      ["INV-101", 1250, "apr"], ["INV-102", 900, "apr"], ["INV-103", 350, "apr"],
    ]);
  } finally {
    db.close();
  }
});
