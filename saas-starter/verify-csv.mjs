import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import postgres from "postgres";
import { startPostgres } from "./proof-postgres.mjs";
import { receiptFromRows, checkCsv } from "../examples/csv-receipt.mjs";

// Local PostgreSQL only. Use the same owner, filters, formatting and total
// sort order for an independent cursor and the export under test. The fixed
// owner in this disposable fixture represents a server-side authorization.
async function sourceReceipt(tx) {
  const cursor = tx`SELECT id::text AS reference, total::text AS amount
      FROM invoices WHERE owner_id = 7 ORDER BY issued, id`.cursor(250);
  async function* source() {
    for await (const batch of cursor) {
      for (const row of batch) yield [row.reference, row.amount];
    }
  }
  return receiptFromRows(["id", "total"], source());
}

async function comparePages(sql, isolation) {
  await sql`DELETE FROM invoices WHERE id = 0`;
  return sql.begin(isolation, async (tx) => {
    const expected = JSON.stringify(await sourceReceipt(tx));
    const first = await tx`COPY (
        SELECT id, total FROM invoices WHERE owner_id = 7
        ORDER BY issued, id LIMIT 1000
      ) TO STDOUT WITH (FORMAT CSV, HEADER)`.readable();
    let bytes = 0;
    async function* download() {
      for await (const chunk of first) {
        bytes += chunk.length;
        yield chunk;
      }
      // Another connection commits between pages. The new row sorts first.
      await sql`INSERT INTO invoices VALUES (0,7,0,10)`;
      const second = await tx`COPY (
          SELECT id, total FROM invoices WHERE owner_id = 7
          ORDER BY issued, id LIMIT 1000 OFFSET 1000
        ) TO STDOUT WITH (FORMAT CSV)`.readable();
      for await (const chunk of second) {
        bytes += chunk.length;
        yield chunk;
      }
    }
    const outcome = await checkCsv(expected, download());
    return { ...outcome, bytes };
  });
}

const root = await mkdtemp("/tmp/inventory-proof-");
let stop, sql;
try {
  stop = startPostgres(root);
  sql = postgres({
    host: root,
    port: 5432,
    user: "sample",
    database: "postgres",
    ssl: false,
    max: 3,
    connection: { statement_timeout: 10000 },
  });
  await sql`CREATE TABLE invoices (
    id integer PRIMARY KEY, owner_id integer NOT NULL,
    issued integer NOT NULL, total integer NOT NULL)`;
  await sql`INSERT INTO invoices SELECT i,7,1,i*10 FROM generate_series(1,2000) AS i`;
  await sql`INSERT INTO invoices VALUES (2001,8,0,99)`;
  const shifted = await comparePages(
    sql,
    "isolation level read committed, read only",
  );
  const stable = await comparePages(
    sql,
    "isolation level repeatable read, read only",
  );
  assert.equal(shifted.bytes, stable.bytes);
  for (const result of [shifted, stable]) {
    assert.equal(result.headerMatches, true);
    assert.equal(result.countMatches, true);
    assert.equal(result.actualRows, 2000);
  }
  assert.equal(shifted.matches, false);
  assert.deepEqual(shifted.firstDifference, { from: 769, to: 1024 });
  assert.equal(stable.matches, true);
  assert.equal(stable.firstDifference, null);
  console.log(JSON.stringify({ shifted, stable }, null, 2));
} finally {
  try {
    await sql?.end({ timeout: 2 });
  } finally {
    stop?.();
    await rm(root, { recursive: true, force: true });
  }
}
