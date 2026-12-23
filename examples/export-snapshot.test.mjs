import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  exportCsv,
  keysetPages,
  offsetPages,
  runCase,
  withInvoices,
  writes,
} from "./export-snapshot.mjs";

// The synthetic memo has no line breaks and id is the first field.
const readIds = (file) =>
  readFileSync(file, "utf8")
    .trimEnd()
    .split("\n")
    .slice(1)
    .map((text) => Number(text.split(",")[0]));

const original = Array.from({ length: 2000 }, (_, i) => i + 1);

for (const snapshot of [false, true]) {
  const outcome = snapshot
    ? "a snapshot keeps every row, even with OFFSET"
    : "unlocked OFFSET repeats 1000 and drops 2000";
  test(outcome, () =>
    withInvoices(({ dir, reader, writer }) => {
      const file = join(dir, "export.csv");
      exportCsv(reader, file, {
        pages: offsetPages,
        snapshot,
        afterPage(number) {
          if (number === 1) writer.exec(writes.insert);
        },
      });
      const ids = readIds(file);
      const expected = snapshot
        ? original
        : [...original.slice(0, 1000), ...original.slice(999, 1999)];
      assert.equal(ids.length, 2000);
      assert.deepEqual(ids, expected);
    }),
  );
}

const good = { matches: true, rows: 2000, firstDifference: null };
const editedGroup = { from: 1281, to: 1536 };
for (const [name, pages, snapshot, write, expected] of [
  [
    "OFFSET",
    offsetPages,
    false,
    "insert",
    { matches: false, rows: 2000, firstDifference: { from: 769, to: 1024 } },
  ],
  ["high-water key", keysetPages, false, "insert", good],
  [
    "high-water key",
    keysetPages,
    false,
    "edit",
    { matches: false, rows: 2000, firstDifference: editedGroup },
  ],
  [
    "high-water key",
    keysetPages,
    false,
    "delete",
    { matches: false, rows: 1999, firstDifference: editedGroup },
  ],
  ["snapshot", keysetPages, true, "insert", good],
  ["snapshot", keysetPages, true, "edit", good],
  ["snapshot", keysetPages, true, "delete", good],
]) {
  test(`${name} with a concurrent ${write}: matches is ${expected.matches}`, async () => {
    const { bytes, ...result } = await runCase({ pages, snapshot, write });
    // Exact keys also keep invoice values out of the evidence.
    assert.deepEqual(result, {
      matches: expected.matches,
      headerMatches: true,
      countMatches: expected.rows === 2000,
      expectedRows: 2000,
      actualRows: expected.rows,
      firstDifference: expected.firstDifference,
      sourceChanged: true,
    });
    assert.ok(bytes > 0);
  });
}

test("keyset pagination preserves the full signed SQLite ID range", () =>
  withInvoices(({ reader, writer }) => {
    writer.exec("DELETE FROM invoices");
    assert.deepEqual([...keysetPages(reader)], []);
    writer.exec(`
      WITH RECURSIVE n(id) AS (
        VALUES (1) UNION ALL SELECT id + 1 FROM n WHERE id < 999
      )
      INSERT INTO invoices SELECT id, '1.00', '' FROM n;
      INSERT INTO invoices VALUES
        (-9223372036854775808, '1.00', ''),
        (9223372036854775806, '1.00', ''),
        (9223372036854775807, '1.00', '');
    `);
    const pages = [...keysetPages(reader)];
    assert.deepEqual(
      pages.map((page) => page.length),
      [1000, 2],
    );
    assert.equal(pages[0][0].id, -(2n ** 63n));
    assert.deepEqual(
      pages[1].map(({ id }) => id),
      [2n ** 63n - 2n, 2n ** 63n - 1n],
    );
  }));

test("wrong contents can have the same row and byte counts", async () => {
  const fixed = await runCase({
    pages: keysetPages,
    snapshot: true,
    write: "edit",
  });
  for (const [pages, write] of [
    [offsetPages, "insert"],
    [keysetPages, "edit"],
  ]) {
    const broken = await runCase({ pages, snapshot: false, write });
    assert.equal(broken.actualRows, fixed.actualRows);
    assert.equal(broken.bytes, fixed.bytes);
    assert.equal(broken.matches, false);
  }
});

test("an error rolls back, closes both connections and cleans up", async () => {
  let opened;
  let wasInTransaction = false;
  await assert.rejects(
    withInvoices((context) => {
      opened = context;
      const { dir, reader } = context;
      const fail = () => {
        wasInTransaction = reader.isTransaction;
        throw new Error("page failed");
      };
      assert.throws(
        () => exportCsv(reader, join(dir, "export.csv"), { afterPage: fail }),
        /page failed/,
      );
      assert.equal(reader.isTransaction, false);
      throw new Error("job failed");
    }),
    /job failed/,
  );
  assert.equal(wasInTransaction, true);
  assert.equal(opened.reader.isOpen, false);
  assert.equal(opened.writer.isOpen, false);
  assert.equal(existsSync(opened.dir), false);
});
