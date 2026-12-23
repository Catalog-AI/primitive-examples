// Export a live SQL table to CSV without repeating, losing or mixing rows.
// Node 24.20+, no dependencies. Synthetic data in a temporary directory.
//   node examples/export-snapshot.mjs
import {
  closeSync,
  createReadStream,
  mkdtempSync,
  openSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { checkCsv, receiptFromRows } from "./csv-receipt.mjs";

const pageSize = 1000;
const columns = ["id", "total", "memo"];
const select = "SELECT id, total, memo FROM invoices";
const toRow = ({ id, total, memo }) => [String(id), total, memo];
const cell = (text) =>
  /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
const line = (row) => row.map(cell).join(",") + "\n";

// Count once, then fetch that many pages by position. An earlier
// insert shifts every later position. (Looping until an empty page would still
// repeat a row, and an earlier delete would still skip one.)
export function* offsetPages(db) {
  const { total } = db.prepare("SELECT count(*) AS total FROM invoices").get();
  const page = db.prepare(`${select} ORDER BY id LIMIT ? OFFSET ?`);
  for (let at = 0; at < total; at += pageSize) yield page.all(pageSize, at);
}

// Continue after the last unique key, up to the highest key at the start. This
// fixes positions, but later pages still see edits and deletes. For a sort that
// is not unique, add the primary key to both the ORDER BY and the cursor.
export function* keysetPages(db) {
  const limit = db.prepare("SELECT max(id) AS high FROM invoices");
  const first = db.prepare(`${select} WHERE id <= ? ORDER BY id LIMIT ?`);
  const next = db.prepare(
    `${select} WHERE id > ? AND id <= ? ORDER BY id LIMIT ?`,
  );
  // SQLite keys are signed 64-bit integers. Don't skip the lowest possible
  // key by using it as a starting cursor, or round two IDs to the same Number.
  for (const query of [limit, first, next]) query.setReadBigInts(true);
  const { high } = limit.get();
  let rows = first.all(high, pageSize);
  while (rows.length) {
    const last = rows.at(-1).id;
    yield rows;
    rows = next.all(last, high, pageSize);
  }
}

// Read every page in one transaction. In WAL mode the first SELECT
// after BEGIN pins the snapshot, while other connections can keep writing.
//
// Use a dedicated connection. This is synchronous, so run a large export in a
// background process. Write to a new private staging file and upload it after
// COMMIT. A long read can delay WAL cleanup. Discard partial output on error.
export function exportCsv(
  db,
  file,
  { pages = keysetPages, snapshot = true, afterPage = () => {} } = {},
) {
  const fd = openSync(file, "wx", 0o600);
  try {
    if (snapshot) db.exec("BEGIN");
    try {
      let number = 0;
      writeFileSync(fd, line(columns));
      for (const rows of pages(db)) {
        writeFileSync(fd, rows.map((row) => line(toRow(row))).join(""));
        afterPage(++number);
      }
      if (snapshot) db.exec("COMMIT");
    } catch (error) {
      if (snapshot && db.isTransaction) db.exec("ROLLBACK");
      throw error;
    }
  } finally {
    closeSync(fd);
  }
}

// Everything below is the demonstration.
const seed = `
  CREATE TABLE invoices (
    id INTEGER PRIMARY KEY, total TEXT NOT NULL, memo TEXT NOT NULL
  );
  WITH RECURSIVE n(id) AS (
    VALUES (1) UNION ALL SELECT id + 1 FROM n WHERE id < 2000
  )
  INSERT INTO invoices
  SELECT id, printf('%d.%02d', id % 90 + 10, id % 100), 'Synthetic, "demo" row'
  FROM n;
`;

// Each write commits on the second connection after page one is exported.
export const writes = {
  insert: "INSERT INTO invoices VALUES (0, '10.00', 'Synthetic late row')",
  edit: "UPDATE invoices SET total = '99.99' WHERE id = 1500",
  delete: "DELETE FROM invoices WHERE id = 1500",
};

export async function withInvoices(use) {
  const dir = mkdtempSync(join(tmpdir(), "export-snapshot-"));
  let writer, reader;
  try {
    const path = join(dir, "source.db");
    writer = new DatabaseSync(path);
    const mode = writer.prepare("PRAGMA journal_mode = WAL").get();
    if (mode.journal_mode !== "wal") throw new Error("WAL is required.");
    writer.exec(seed);
    reader = new DatabaseSync(path, { readOnly: true });
    return await use({ dir, reader, writer });
  } finally {
    reader?.close();
    writer?.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

// One unpaged statement, independent of the paging and CSV code under test.
async function takeReceipt(db) {
  const rows = db.prepare(`${select} ORDER BY id`).all().map(toRow);
  return JSON.stringify(await receiptFromRows(columns, rows));
}

export function runCase({ pages, snapshot, write }) {
  return withInvoices(async ({ dir, reader, writer }) => {
    const file = join(dir, "export.csv");
    const trusted = await takeReceipt(reader);
    exportCsv(reader, file, {
      pages,
      snapshot,
      afterPage(number) {
        if (number === 1) writer.exec(writes[write]);
      },
    });
    const result = await checkCsv(trusted, createReadStream(file));
    // Prove the write really committed, even when the export ignored it.
    const sourceChanged = (await takeReceipt(reader)) !== trusted;
    return { ...result, bytes: statSync(file).size, sourceChanged };
  });
}

async function demo() {
  const offset = { read: "OFFSET", pages: offsetPages, snapshot: false };
  const keyset = {
    read: "high-water key",
    pages: keysetPages,
    snapshot: false,
  };
  const fixed = { read: "key + snapshot", pages: keysetPages, snapshot: true };
  const evidence = [];
  for (const [strategy, write] of [
    [offset, "insert"],
    [keyset, "insert"],
    [keyset, "edit"],
    [keyset, "delete"],
    [fixed, "insert"],
    [fixed, "edit"],
    [fixed, "delete"],
  ]) {
    const result = await runCase({ ...strategy, write });
    const range = result.firstDifference;
    evidence.push({
      read: strategy.read,
      "write after page 1": write,
      rows: result.actualRows,
      bytes: result.bytes,
      "count matches": result.countMatches,
      "contents match": result.matches,
      "first differing rows": range ? `${range.from}-${range.to}` : "none",
    });
    if (strategy.snapshot && !result.matches) process.exitCode = 1;
  }
  console.table(evidence);
}

if (import.meta.main) await demo();
