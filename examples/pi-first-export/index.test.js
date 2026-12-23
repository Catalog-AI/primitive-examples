import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import firstExport from "./index.js";

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "pi local export-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const commands = [];
  firstExport({ registerCommand: (name, { handler }) => commands.push({ name, handler }) });
  assert.deepEqual(commands.map(c => c.name), ["first-export"]);
  const notices = [];
  const ctx = {
    cwd, hasUI: true, mode: "tui", isProjectTrusted: () => true,
    ui: {
      confirm: async (_, message) => {
        assert.ok(message.includes(join(cwd, "first-export")));
        return true;
      },
      notify: (_, level) => notices.push(level),
    },
  };
  return { cwd, ctx, notices, command: commands[0].handler };
}

test("only an explicitly confirmed command in the same trusted terminal project can write", async (t) => {
  const { cwd, ctx, command } = fixture(t);
  const neverPrompt = { ...ctx.ui, confirm: () => assert.fail("unexpected confirmation") };
  const guarded = { ...ctx, ui: neverPrompt };
  await assert.rejects(command("", { ...guarded, hasUI: false }), /Pi terminal/);
  await assert.rejects(command("", { ...guarded, mode: "rpc" }), /Pi terminal/);
  await command("other-directory", guarded);
  await command("", { ...guarded, isProjectTrusted: () => false });
  await command("", { ...guarded, signal: AbortSignal.abort() });
  for (const answer of [false, undefined, "yes"]) {
    await command("", { ...ctx, ui: { ...ctx.ui, confirm: async () => answer } });
  }

  const controller = new AbortController();
  await command("", { ...ctx, signal: controller.signal, ui: {
    ...ctx.ui, confirm: async (_, message, { signal }) => {
      assert.equal(signal, controller.signal);
      controller.abort();
      return true;
    },
  } });
  const moved = { ...ctx };
  moved.ui = { ...ctx.ui, confirm: async () => {
    moved.cwd = join(cwd, "other");
    return true;
  } };
  await command("", moved);
  ctx.ui.confirm = async () => {
    ctx.isProjectTrusted = () => false;
    return true;
  };
  await command("", ctx);
  assert.deepEqual(readdirSync(cwd), []);
});

test("a fresh project saves one CSV and a repeat leaves the existing database untouched", async (t) => {
  const { cwd, ctx, notices, command } = fixture(t);
  await command("", ctx);
  assert.deepEqual(notices, ["info"]);
  const file = join(cwd, "first-export", "first-export.sqlite");
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const results = db.prepare("SELECT * FROM exports").all();
    assert.equal(results.length, 1);
    const [saved] = results;
    assert.equal(saved.id, "november");
    assert.equal(saved.month, "2026-11");
    assert.equal(saved.rows, 100000);
    assert.equal(Buffer.byteLength(saved.csv), 2377880);
    assert.equal(createHash("sha256").update(saved.csv).digest("hex"), saved.sha256);
  } finally {
    db.close();
  }
  const before = readFileSync(file);
  await command("", ctx);
  assert.deepEqual(notices, ["info", "error"]);
  assert.deepEqual(readFileSync(file), before);
});

test("an existing link never runs a worker", { skip: process.platform === "win32" }, async (t) => {
  const { cwd, ctx, notices, command } = fixture(t);
  const other = join(cwd, "other");
  mkdirSync(other);
  writeFileSync(join(other, "worker.mjs"), "import { writeFileSync } from 'node:fs'; writeFileSync('ran', 'yes');");
  symlinkSync(other, join(cwd, "first-export"));
  await command("", ctx);
  assert.deepEqual(notices, ["error"]);
  assert.deepEqual(readdirSync(other), ["worker.mjs"]);
});
