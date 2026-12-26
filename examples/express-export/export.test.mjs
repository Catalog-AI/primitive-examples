import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { hash } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fileURLToPath } from "node:url";
import express from "express";
import { exportRouter } from "./exports.mjs";

const cli = fileURLToPath(import.meta.resolve("@primitivesystemsdev/first-worker/examples/first-worker.mjs"));

function setup(t, canExport) {
  const root = mkdtempSync(join(tmpdir(), "express-export-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = (cwd, ...args) => execFileSync(process.execPath, args, { cwd, env: {}, encoding: "utf8" });
  run(root, cli, "--init");
  const dir = join(root, "first-export");
  const work = () => JSON.parse(run(dir, "worker.mjs", "work-next"));

  // The test controls the signed-in user on the server, never via an HTTP header.
  async function asUser(user, exercise, dropReply = false) {
    const db = new DatabaseSync(join(dir, "first-export.sqlite"));
    const app = express();
    app.use("/exports", (req, res, next) => {
      req.user = user;
      if (dropReply) res.json = () => res.destroy();
      next();
    }, exportRouter(db, canExport));
    const server = app.listen(0, "127.0.0.1");
    try {
      await once(server, "listening");
      const url = `http://127.0.0.1:${server.address().port}/exports/report`;
      const put = (month) => fetch(url, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ month }),
      });
      const status = (method = "GET") => fetch(url, { method });
      const file = (method = "GET") => fetch(url + "/file", { method });
      await exercise({ db, put, status, file });
    } finally {
      await new Promise(resolve => server.close(resolve));
      db.close();
    }
  }

  return { asUser, work, dir };
}

const alice = { id: "alice" };
const bob = { id: "bob" };

test("a lost reply and a stopped Express app leave one recoverable export", async (t) => {
  const { asUser, work } = setup(t);
  await asUser(alice, async ({ put }) => {
    await assert.rejects(put("2026-11"), TypeError);
  }, true);
  await asUser(alice, async ({ put, status, file }) => {
    assert.deepEqual(await (await status()).json(), { status: "pending", month: "2026-11" });
    const retry = await put("2026-11");
    assert.equal(retry.status, 202);
    assert.equal(retry.headers.get("location"), "/exports/report");
    assert.equal((await put("2026-12")).status, 409);
    assert.equal((await file()).status, 409);
  });

  // No listener or web database connection is open while the CLI works.
  const saved = work();
  assert.equal(saved.status, "succeeded");
  assert.equal(saved.rows, 100_000);
  assert.equal(saved.sha256, "0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e");
  await asUser(alice, async ({ put, status, file }) => {
    assert.equal((await put("2026-11")).status, 200);
    assert.equal((await put("2026-12")).status, 409);
    const receipt = await (await status()).json();
    assert.equal(receipt.sha256, saved.sha256);
    const response = await file();
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-disposition"), /export-2026-11\.csv/);
    assert.match(response.headers.get("cache-control"), /no-store/);
    const csv = await response.bytes();
    assert.equal(csv.length, 2_377_880);
    assert.equal(hash("sha256", csv), receipt.sha256);
  });
  assert.deepEqual(work(), { status: "idle" });
});

test("two users can reuse a key without sharing an export", async (t) => {
  const { asUser, work } = setup(t);
  await asUser(undefined, async ({ put, status, file }) => {
    for (const response of [await put("2026-11"), await status(), await file()]) {
      assert.equal(response.status, 401);
    }
  });
  await asUser(alice, async ({ put }) => {
    assert.equal((await put("2026-13")).status, 400);
    assert.equal((await put("2026-11")).status, 202);
  });
  const first = work();
  await asUser(bob, async ({ put, status, file }) => {
    assert.equal((await status()).status, 404);
    assert.equal((await file()).status, 404);
    assert.equal((await put("2026-12")).status, 202);
  });
  const second = work();
  assert.notEqual(first.id, second.id);
  assert.equal(second.month, "2026-12");
  await asUser(alice, async ({ status }) => {
    assert.equal((await (await status()).json()).sha256, first.sha256);
  });
});

test("the owner loses export access while the server is stopped", async (t) => {
  const readers = new Set([alice.id]);
  const { asUser, work } = setup(t, async id => readers.has(id));
  await asUser(bob, async ({ status }) => assert.equal((await status()).status, 403));
  await asUser(alice, async ({ put }) => assert.equal((await put("2026-11")).status, 202));

  readers.delete(alice.id);
  const saved = work();
  assert.equal(saved.rows, 100_000);
  await asUser(alice, async ({ put, status, file }) => {
    for (const reply of [
      await put("2026-11"), await status(), await status("HEAD"), await file(), await file("HEAD"),
    ]) {
      assert.equal(reply.status, 403);
      assert.match(reply.headers.get("cache-control"), /no-store/);
      assert.equal(reply.headers.get("location"), null);
      assert.equal(reply.headers.get("content-disposition"), null);
      assert.match(await reply.text(), /^(Forbidden)?$/);
    }

    readers.add(alice.id);
    assert.equal((await (await status()).json()).sha256, saved.sha256);
    assert.equal(hash("sha256", await (await file()).bytes()), saved.sha256);
  });
  assert.deepEqual(work(), { status: "idle" });
});

test("a failed permission check never saves the request", async (t) => {
  const { asUser, work } = setup(t, async () => { throw Error("private lookup failed"); });
  await asUser(alice, async ({ put }) => {
    const reply = await put("2026-11");
    assert.equal(reply.status, 503);
    assert.equal(reply.headers.get("retry-after"), "1");
    assert.equal(await reply.text(), "Service Unavailable");
  });
  assert.deepEqual(work(), { status: "idle" });
});

test("a file that contradicts its receipt is never sent", async (t) => {
  const { asUser, work } = setup(t);
  await asUser(alice, async ({ put }) => assert.equal((await put("2026-11")).status, 202));
  const saved = work();
  await asUser(bob, async ({ put, file }) => {
    assert.equal((await file()).status, 404);
    assert.equal((await put("2026-12")).status, 202);
  });
  const other = work();

  await asUser(alice, async ({ db, status, file }) => {
    // Only the disposable database from setup() changes, one row at a time.
    const change = (set, ...values) => {
      assert.equal(db.prepare(`UPDATE exports SET ${set} WHERE id = ?`).run(...values, saved.id).changes, 1);
    };
    const intact = async () => {
      const head = await file("HEAD");
      assert.equal(head.status, 200);
      assert.equal(head.headers.get("content-length"), String(saved.bytes));
      const response = await file();
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("content-type"), "text/csv; charset=utf-8");
      const csv = await response.bytes();
      assert.equal(csv.length, saved.bytes);
      assert.equal(hash("sha256", csv), saved.sha256);
      return new TextDecoder().decode(csv);
    };
    const csv = await intact();
    const wrong = `${csv[0] === "#" ? "!" : "#"}${csv.slice(1)}`;
    assert.equal(Buffer.byteLength(wrong), saved.bytes);

    for (const [name, set, ...values] of [
      ["wrong body with the same byte count", "csv = ?", wrong],
      ["truncated body", "csv = ?", csv.slice(0, 1000)],
      ["missing file", "csv = NULL"],
      ["byte count mismatch", "bytes = bytes + 1"],
    ]) {
      change(set, ...values);
      const receipt = await (await status()).json();
      assert.equal(receipt.status, "succeeded", name);
      assert.equal(receipt.sha256, saved.sha256, name);
      for (const method of ["GET", "HEAD"]) {
        const response = await file(method);
        assert.equal(response.status, 500, `${method} ${name}`);
        assert.equal(response.headers.get("content-disposition"), null);
        assert.match(response.headers.get("content-type"), /^text\/plain/);
        assert.match(response.headers.get("cache-control"), /no-store/);
        assert.equal(await response.text(), method === "GET" ? "Internal Server Error" : "");
      }
      change("csv = ?, bytes = ?", csv, saved.bytes);
    }

    // A row without a digest is still pending, even if it already has a body.
    change("sha256 = NULL");
    assert.equal((await file()).status, 409);
    change("sha256 = ?", saved.sha256);
    await intact();
  });

  await asUser(bob, async ({ file }) => {
    assert.equal(hash("sha256", await (await file()).bytes()), other.sha256);
  });
});

test("a busy SQLite writer leaves the key available for retry", async (t) => {
  const { asUser, dir } = setup(t);
  await asUser(alice, async ({ put, status }) => {
    const writer = new DatabaseSync(join(dir, "first-export.sqlite"));
    try {
      writer.exec("BEGIN IMMEDIATE");
      const busy = await put("2026-11");
      assert.equal(busy.status, 503);
      assert.equal(busy.headers.get("retry-after"), "1");
    } finally {
      writer.close();
    }
    assert.equal((await status()).status, 404);
    assert.equal((await put("2026-11")).status, 202);
  });
});

test("the router never acknowledges work that the caller can roll back", async (t) => {
  const { asUser, work } = setup(t);
  await asUser(alice, async ({ db, put, status, file }) => {
    db.exec("BEGIN");
    try {
      const reply = await put("2026-11");
      assert.equal(reply.status, 503);
      assert.equal(reply.headers.get("retry-after"), "1");
      assert.equal((await status()).status, 503);
      assert.equal((await file()).status, 503);
    } finally {
      db.exec("ROLLBACK");
    }
    assert.equal((await status()).status, 404);
    assert.equal((await put("2026-11")).status, 202);
  });
  assert.equal(work().status, "succeeded");
  assert.equal(work().status, "idle");
});

test("the demo operator checks the saved month and leaves an older export pending", (t) => {
  const { dir } = setup(t);
  const id = hash("sha256", JSON.stringify(["demo", "november"]));
  const run = (...args) => JSON.parse(execFileSync(process.execPath, ["worker.mjs", ...args], {
    cwd: dir, env: {}, encoding: "utf8",
  }));
  const finish = () => JSON.parse(execFileSync(process.execPath, [
    fileURLToPath(new URL("finish-november.mjs", import.meta.url)),
  ], { cwd: join(dir, ".."), env: {}, stdio: "pipe", encoding: "utf8" }));
  run("request", "october", "2026-10");
  assert.throws(finish, /November is unconfirmed/);
  assert.deepEqual(run("summary"), { pending: 1, completed: 0 });
  run("request", id, "2026-11");
  const selected = finish();
  assert.equal(selected.id, id);
  assert.equal(selected.rows, 100_000);
  assert.deepEqual(finish(), selected);
  assert.deepEqual(run("summary"), { pending: 1, completed: 1 });
  assert.equal(run("status", "october").status, "pending");
});

test("the demo operator refuses the right key with another month", (t) => {
  const { dir } = setup(t);
  const id = hash("sha256", JSON.stringify(["demo", "november"]));
  execFileSync(process.execPath, ["worker.mjs", "request", id, "2026-12"], { cwd: dir, env: {} });
  assert.throws(() => execFileSync(process.execPath, [
    fileURLToPath(new URL("finish-november.mjs", import.meta.url)),
  ], { cwd: join(dir, ".."), env: {}, stdio: "pipe" }), /November is unconfirmed/);
  const status = execFileSync(process.execPath, ["worker.mjs", "status", id], { cwd: dir, env: {} });
  assert.deepEqual(JSON.parse(status), { id, month: "2026-12", status: "pending" });
});
