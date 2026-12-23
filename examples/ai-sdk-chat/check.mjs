import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { Chat } from "@ai-sdk/react";
import { convertToModelMessages } from "ai";
import { approvalTransport } from "./approval.ts";
import { demoModel, sample } from "./demo.mjs";
import { inventoryChat, setup, workNext } from "./inventory.ts";

const scope = { owner: "alice", chat: "first", action: "jan" };
const expected = { state: "done", trials: 100000, stockouts: 49415, totalShortfall: 1319085 };

function session(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  setup(db);
  return { db, server: inventoryChat(db, scope) };
}

for (const approved of [true, false]) {
  test(`Chat stays idle and sends only the explicit ${approved ? "approval" : "denial"}`, async t => {
    const { db, server } = session(t);
    const saved = await server.propose(demoModel(), sample);
    const id = saved.parts[0].approval.id;
    const bodies = [];
    const chat = new Chat({
      id: saved.id, messages: [saved],
      transport: approvalTransport("/approval", async (_url, init) => {
        const body = JSON.parse(init.body);
        bodies.push(body);
        return server.decide(body);
      }),
    });
    assert.equal(workNext(db), false);
    await chat.addToolApprovalResponse({ id, approved });
    assert.deepEqual(bodies, []);
    assert.equal(server.read().parts[0].state, "approval-requested");
    await chat.sendMessage();
    assert.equal(chat.error, undefined);
    assert.deepEqual(bodies, [{ id, approved }]);
    const received = chat.messages.at(-1);
    assert.equal(received.id, saved.id);
    assert.equal(received.parts[0].state, approved ? "output-available" : "output-denied");
    assert.deepEqual(received.parts[0].output, approved ? { state: "queued" } : undefined);
    assert.throws(() => server.decide({ id, approved: !approved }), /pending/);
    assert.equal(workNext(db), approved);
    assert.equal(workNext(db), false);
    assert.deepEqual(server.read().parts[0].output, approved ? expected : undefined);
  });
}

test("recover after dropping the response and reopening the database twice", async t => {
  const dir = mkdtempSync(join(tmpdir(), "inventory-chat-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "state.sqlite");
  const model = demoModel();
  let db = new DatabaseSync(file);
  t.after(() => { if (db.isOpen) db.close(); });
  setup(db);
  const server = inventoryChat(db, scope);
  const saved = await server.propose(model, sample);
  const id = saved.parts[0].approval.id;
  server.decide({ id, approved: true }); // Lose the HTTP reply after commit.
  const observer = new DatabaseSync(file, { readOnly: true });
  try {
    assert.equal(inventoryChat(observer, scope).read().parts[0].output.state, "queued");
  } finally {
    observer.close();
  }
  db.close();

  db = new DatabaseSync(file);
  const reopened = inventoryChat(db, scope);
  assert.equal(reopened.read().parts[0].output.state, "queued");
  assert.throws(() => reopened.decide({ id, approved: true }), /pending/);
  assert.equal(workNext(db), true);
  db.close();

  db = new DatabaseSync(file, { readOnly: true });
  const owner = inventoryChat(db, scope);
  const final = owner.read();
  assert.equal(final.id, saved.id);
  assert.deepEqual(final.parts[0].output, expected);
  assert.equal(inventoryChat(db, { ...scope, owner: "bob" }).read(), null);
  assert.deepEqual(await owner.propose(model, sample), final);
  assert.equal(model.doGenerateCalls.length, 1);
  const history = await convertToModelMessages([final]);
  assert.deepEqual(history.at(-1).content.find(p => p.type === "tool-result").output.value, expected);
});

test("an approval ID cannot change the owner, chat, action or input", async t => {
  const { db, server } = session(t);
  const saved = await server.propose(demoModel(), sample);
  const body = { id: saved.parts[0].approval.id, approved: true };
  for (const change of [{ owner: "bob" }, { chat: "second" }, { action: "feb" }]) {
    const other = inventoryChat(db, { ...scope, ...change });
    assert.equal(other.read(), null);
    assert.throws(() => other.decide(body), /pending/);
  }
  assert.throws(() => server.decide({ ...body, id: "wrong" }), /pending/);
  assert.throws(() => server.decide({ ...body, input: { stock: 0 } }));
  assert.throws(() => server.decide({ ...body, approved: "false" }));
  await assert.rejects(server.propose(demoModel(), { ...sample, stock: 1 }), /different/);
  assert.deepEqual(server.read(), saved);
  assert.equal(workNext(db), false);
});

test("reject a changed proposal and keep simultaneous matching requests on one receipt", async t => {
  const { db, server } = session(t);
  await assert.rejects(server.propose(demoModel({ ...sample, trials: 1 }), sample), /matching/);
  await assert.rejects(server.propose(demoModel(), { ...sample, trials: 1000001 }));
  assert.equal(server.read(), null);
  const [a, b] = await Promise.all([
    server.propose(demoModel(), sample), server.propose(demoModel(), sample),
  ]);
  assert.deepEqual(a, b);
  db.exec("BEGIN");
  assert.throws(() => server.decide({ id: a.parts[0].approval.id, approved: true }), /autocommit/);
  db.exec("ROLLBACK");
  assert.equal(workNext(db), false);
});
