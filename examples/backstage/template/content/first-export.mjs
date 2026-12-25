/*
Adapted from primitivesystemsdev/nextjs-background-jobs v0.1.0, first-export.mjs.
MIT License

Copyright (c) 2026 Agentic Commerce Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
import assert from "node:assert/strict";
import { hash } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Worker, isMainThread, workerData } from "node:worker_threads";

// The CSV and the optional saved report use the same 200 synthetic sales.
const subtotals = Array.from({ length: 200 }, (_, i) => (((i + 1) * 47 + 13) % 997) + 1);

export function summarize({ minimumCents }) {
  if (!Number.isSafeInteger(minimumCents) || minimumCents < 0) throw new Error("Invalid minimum");
  const sales = subtotals.filter(cents => cents >= minimumCents);
  return { rows: sales.length, totalCents: sales.reduce((sum, cents) => sum + cents, 0) };
}

function publish({ file, stop }) {
  const db = new DatabaseSync(file);
  try {
    const { month } = db.prepare("SELECT month FROM exports WHERE id=1").get();
    let csv = "account_id,month,batch,subtotal_cents\n";
    for (const [index, cents] of subtotals.entries()) {
      csv += `demo,${month},${index + 1},${cents}\n`;
    }

    // Simulate losing the worker on either side of the SQLite commit.
    if (stop === "before-write") return;
    db.prepare(
      "UPDATE exports SET csv=?, writes=writes+1 WHERE id=1 AND csv IS NULL",
    ).run(csv);
  } finally {
    db.close();
    if (stop) process.exitCode = 42;
  }
}

async function demo() {
  const stop = process.argv[2] ?? "${{ values.stop }}";
  if (!["before-write", "after-write"].includes(stop) || process.argv.length > 3) {
    throw new Error("Usage: node first-export.mjs [before-write|after-write]");
  }

  const dir = mkdtempSync(join(tmpdir(), "first-export-"));
  const file = join(dir, "exports.sqlite");
  try {
    const app = new DatabaseSync(file);
    try {
      app.exec(`CREATE TABLE exports (
        id INTEGER PRIMARY KEY, owner TEXT, month TEXT, csv TEXT, writes INTEGER DEFAULT 0
      );
      INSERT INTO exports (id, owner, month) VALUES (1, 'alice', '2026-11')`);
    } finally {
      app.close();
    }

    const exits = [];
    const writes = [];
    for (const interruption of [stop, null]) {
      const worker = new Worker(new URL(import.meta.url), {
        workerData: { file, stop: interruption },
        env: {},
      });
      const [code] = await once(worker, "exit");
      exits.push(code);
      const reader = new DatabaseSync(file, { readOnly: true });
      try {
        const lookup = reader.prepare(
          "SELECT csv, writes FROM exports WHERE id=? AND owner=?",
        );
        assert.equal(lookup.get(1, "bob"), undefined);
        const row = lookup.get(1, "alice");
        writes.push(row.writes);
        if (interruption === "before-write") {
          assert.equal(row.csv, null);
        } else {
          assert.equal(Buffer.byteLength(row.csv), 4107);
          assert.equal(
            hash("sha256", row.csv),
            "a1e1d2a5788c23148cd3930e70b642c2d6afdb9bd4b43159907876879cd99ace",
          );
        }
      } finally {
        reader.close();
      }
    }
    assert.deepEqual(exits, [42, 0]);
    assert.deepEqual(writes, [stop === "before-write" ? 0 : 1, 1]);
    console.log(JSON.stringify({ stop, exits, writes, bytes: 4107, secondOwnerDenied: true }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  if (isMainThread) await demo();
  else publish(workerData);
}
