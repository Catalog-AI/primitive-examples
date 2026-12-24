import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

test("a later worker uses the saved workbook, even after the file is gone", t => {
  const here = import.meta.dirname;
  const cwd = mkdtempSync(join(here, ".test-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const file of ["sample.mjs", "submit.mjs", "reconcile.mjs"]) {
    copyFileSync(join(here, file), join(cwd, file));
  }
  function run(args, input) {
    return execFileSync(process.execPath, args, {
      cwd, input, encoding: "utf8", stdio: "pipe", timeout: 30000,
    });
  }
  const worker = (...args) => JSON.parse(run(["first-job/worker.mjs", ...args]));
  const submit = (id, bytes) => JSON.parse(run(["submit.mjs", id], bytes));

  const cli = join(here, "node_modules/.bin/primitive-first-worker");
  const init = [cli, "--init", "--from", "./reconcile.mjs#reconcile"];
  run(init);
  assert.throws(() => worker("summary"), { status: 1, stderr: /No queue exists/ });
  run(["sample.mjs"]);
  const good = readFileSync(join(cwd, "week.xlsx"));
  const bad = readFileSync(join(cwd, "bad.xlsx"));
  assert.deepEqual(submit("week-47", good), { id: "week-47", status: "pending" });
  rmSync(join(cwd, "week.xlsx"));
  assert.throws(() => run(init), { status: 1, stderr: /first-job already exists/ });
  assert.deepEqual(submit("week-47", good), { id: "week-47", status: "pending" });
  assert.deepEqual(worker("summary"), { pending: 1, completed: 0 });
  assert.throws(() => submit("week-47", bad), { status: 1, stderr: /Different workbook/ });

  const receipt = worker("work-next", "--id", "week-47");
  assert.equal(receipt.status, "succeeded");
  const report = worker("result", "week-47");
  assert.deepEqual(report, {
    ok: true, matched: 1501, exceptions: 3,
    first: [
      { order: "PO-412", sku: "00014", ordered: 30, received: 26 },
      { order: "PO-419", sku: "00012", ordered: 18, received: 20 },
      { order: "PO-419", sku: "00023", ordered: 6, received: 0 },
    ],
  });
  assert.equal(report.matched + report.exceptions, 1504);
  assert.equal(receipt.sha256, createHash("sha256").update(JSON.stringify(report)).digest("hex"));
  assert.deepEqual(submit("week-47", good), receipt);
  assert.deepEqual(worker("summary"), { pending: 0, completed: 1 });
  assert.deepEqual(worker("work-next"), { status: "idle" });

  assert.equal(submit("week-48", bad).status, "pending");
  assert.equal(worker("work-next", "--id", "week-48").status, "succeeded");
  assert.deepEqual(worker("summary"), { pending: 0, completed: 2 });
  assert.deepEqual(worker("result", "week-48"), {
    ok: false, sheet: "Receipts", row: 4,
    issue: "Enter Received as a number from 1 to 1000000 in whole units.",
  });

  const text = Buffer.from("Order,SKU,Ordered\nPO-412,00012,100\n");
  assert.equal(submit("misnamed", text).status, "pending");
  assert.equal(worker("work-next", "--id", "misnamed").status, "succeeded");
  const invalid = worker("result", "misnamed");
  assert.equal(invalid.ok, false);
  assert.match(invalid.issue, /xlsx/);
});
