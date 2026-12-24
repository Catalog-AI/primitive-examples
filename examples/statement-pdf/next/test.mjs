// Local handler check from the examples checkout. No browser, Next server or real sessions.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { snapshot } from "../fixture.mjs";
import { render } from "../jobs/statements.ts";
import { statementRoute } from "./statement.mjs";

test("queue an approved statement and recheck all its pages on download", async (t) => {
  // Use the package's installed pdf-lib, but never open an existing queue.
  const dir = mkdtempSync(join(import.meta.dirname, "../.statement-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "jobs"));
  for (const name of ["local.mts", "sqlite-loader.mjs", "jobs/statements.ts"]) {
    copyFileSync(new URL("../" + name, import.meta.url), join(dir, name));
  }
  const run = (...args) => execFileSync(process.execPath, args, {
    cwd: dir, env: {}, encoding: "utf8", timeout: 30_000,
  });
  const cli = fileURLToPath(new URL("../../first-worker.mjs", import.meta.url));
  run(cli, "--init", "--from", "./local.mts#renderStatement", "--name", "statements");
  const worker = () => JSON.parse(run("first-job-statements/worker.mjs", "work-next")).status;

  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE approved_statements(account, revision, month, page_count);
    CREATE TABLE statement_pages(account, revision, page, code, received, picked, returns);
    CREATE TABLE site_access(viewer, account, code);
  `);
  const { account, month, sites } = snapshot;
  const revision = "r7";
  db.prepare("INSERT INTO approved_statements VALUES (?,?,?,?)").run(account, revision, month, sites.length);
  for (const [i, site] of sites.entries()) {
    db.prepare("INSERT INTO statement_pages VALUES (?,?,?,?,?,?,?)")
      .run(account, revision, i + 1, site.code, site.received, site.picked, site.returns);
    db.prepare("INSERT INTO site_access VALUES (?,?,?)").run("reader", account, site.code);
  }

  const origin = "https://statements.invalid";
  process.env.STATEMENT_ORIGIN = origin;
  process.env.STATEMENT_PDF_DIR = dir;
  let session;
  let allow = false;
  const handle = statementRoute({
    database: () => db, readSession: () => session, canSubmit: () => allow,
  });
  function send(method, from = origin) {
    const url = `${origin}/api/statements/${account}/${revision}/pdf`;
    return handle(new Request(url, { method, headers: { origin: from } }), {
      params: Promise.resolve({ account, revision }),
    });
  }

  assert.equal((await send("GET")).status, 401);
  session = { sessionId: "local", viewerId: "reader", accountId: account };
  assert.equal((await send("POST")).status, 403);
  allow = true;
  assert.equal((await send("POST", "https://other.invalid")).status, 403);
  assert.equal((await send("GET")).status, 503);
  assert.equal((await send("POST")).status, 202);
  assert.equal((await send("GET")).status, 202);
  assert.equal(worker(), "succeeded");
  const reply = await send("GET");
  assert.equal(reply.status, 200);
  assert.equal(reply.headers.get("content-type"), "application/pdf");
  assert.equal(reply.headers.get("cache-control"), "private, no-store");
  assert.equal(reply.headers.get("content-security-policy"), "default-src 'none'; frame-ancestors 'none'");
  assert.equal(reply.headers.get("x-content-type-options"), "nosniff");
  const expected = await render(snapshot, new AbortController().signal);
  assert.deepEqual(new Uint8Array(await reply.arrayBuffer()), expected);

  // A different active account must block the old URL even if site grants remain.
  session.accountId = "AC-00991";
  assert.equal((await send("GET")).status, 404);
  session.accountId = account;
  db.prepare("DELETE FROM site_access WHERE code = ?").run(sites[0].code);
  assert.equal((await send("GET")).status, 404);
  assert.equal(worker(), "idle");
});
