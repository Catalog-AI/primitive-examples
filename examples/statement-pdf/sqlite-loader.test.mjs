import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { snapshot } from "./fixture.mjs";
import { sqliteStatementLoader } from "./sqlite-loader.mjs";

test("preserve page order and recheck access to the whole statement on every read", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE approved_statements (
      account TEXT, revision TEXT, month TEXT NOT NULL, page_count INTEGER NOT NULL,
      PRIMARY KEY (account, revision)
    ) STRICT;
    CREATE TABLE statement_pages (
      account TEXT, revision TEXT, page INTEGER, code TEXT NOT NULL,
      received INTEGER NOT NULL, picked INTEGER NOT NULL, returns INTEGER NOT NULL,
      PRIMARY KEY (account, revision, page), UNIQUE (account, revision, code)
    ) STRICT;
    CREATE TABLE site_access (
      viewer TEXT, account TEXT, code TEXT, PRIMARY KEY (viewer, account, code)
    ) STRICT;
  `);

  const { month, account, sites } = snapshot;
  const keys = { viewerId: "reader", account, revision: "r7" };
  const order = [sites[2], sites[0], sites[1]];
  db.prepare("INSERT INTO approved_statements VALUES (?, ?, ?, ?)").run(account, "r7", month, order.length);
  const page = db.prepare("INSERT INTO statement_pages VALUES (?, ?, ?, ?, ?, ?, ?)");
  const grant = db.prepare("INSERT INTO site_access VALUES (?, ?, ?)");
  for (const [i, site] of order.entries()) {
    page.run(account, "r7", i + 1, site.code, site.received, site.picked, site.returns);
    grant.run("reader", account, site.code);
  }

  const load = sqliteStatementLoader(db, keys);
  const bytes = JSON.stringify({ month, account, sites: order });
  assert.equal(JSON.stringify(await load()), bytes);
  db.exec("PRAGMA reverse_unordered_selects = ON");
  assert.equal(JSON.stringify(await load()), bytes);
  for (const change of [{ revision: "r8" }, { account: "AC-99999" }, { viewerId: "other" }, { viewerId: null }]) {
    const denied = sqliteStatementLoader(db, { ...keys, ...change });
    assert.equal(await denied(), null);
  }

  db.prepare("DELETE FROM site_access WHERE code = ?").run(sites[0].code);
  grant.run("reader", "AC-99999", sites[0].code);
  assert.equal(await load(), null);
  grant.run("reader", account, sites[0].code);
  assert.equal(JSON.stringify(await load()), bytes);
  db.exec("DELETE FROM statement_pages WHERE page = 3");
  assert.equal(await load(), null);
});
