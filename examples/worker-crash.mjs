// Node 24. A synthetic retry exercise, runs locally without an account.
// Each attempt commits the CSV and its key together in a disposable SQLite file.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Worker, isMainThread, workerData } from "node:worker_threads";

const expected = "0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e";
const rows = 100_000;

if (!isMainThread) {
  const { file, attempt, key } = workerData;
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE IF NOT EXISTS exports (id TEXT PRIMARY KEY, csv TEXT NOT NULL)");
  const csv = ["account,month,row,total_cents"];
  for (let i = 0; i < rows; i++) csv.push(`alice,2026-11,${i},${(17 * i) % 997}`);
  db.prepare("INSERT INTO exports VALUES (?, ?) ON CONFLICT(id) DO NOTHING").run(key, csv.join("\n") + "\n");
  db.close();
  // Simulate a crash after commit and before acknowledgement.
  process.exit(attempt === 1 ? 42 : 0);
} else {
  const duplicate = process.argv[2] === "--duplicate";
  if (process.argv.length > (duplicate ? 3 : 2)) throw Error("Usage: node worker-crash.mjs [--duplicate]");
  const dir = mkdtempSync(join(tmpdir(), "primitive-example-"));
  try {
    const file = join(dir, "exports.sqlite");
    const exits = [];
    for (const attempt of [1, 2]) {
      const key = duplicate ? "attempt-" + attempt : "alice/2026-11/report-1";
      exits.push(
        await new Promise((resolve, reject) => {
          const worker = new Worker(new URL(import.meta.url), { workerData: { file, attempt, key } });
          worker.once("error", reject);
          worker.once("exit", resolve);
        }),
      );
    }
    assert.deepEqual(exits, [42, 0]);
    const db = new DatabaseSync(file, { readOnly: true });
    const records = db.prepare("SELECT csv FROM exports").all();
    db.close();
    assert.equal(records.length, duplicate ? 2 : 1);
    for (const { csv } of records) {
      assert.equal(Buffer.byteLength(csv), 2377880);
      assert.equal(createHash("sha256").update(csv).digest("hex"), expected);
    }
    console.log(JSON.stringify({ exits, writes: records.length, rows, sha256: expected }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
