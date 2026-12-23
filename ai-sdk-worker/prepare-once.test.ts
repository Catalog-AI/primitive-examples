import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test, { type TestContext } from 'node:test';
import { Worker } from 'node:worker_threads';
import { Jobs } from '@primitivesystemsdev/sdk';
import { input, propose, target } from './approval-fixture.ts';
import { inventoryRequest, prepare, prepareOnce } from './inventory-tools.ts';

const action = '7d0f5f0e-3c58-4c39-9d0c-0f6f2f6f2a11';
const jobs = new Jobs({
  baseUrl: 'http://127.0.0.1:4310',
  apiKey: 'synthetic',
  retries: 0,
});

// A real file, so tests can restart the app or open a second connection.
function database(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'prepare-once-'));
  const path = join(dir, 'requests.db');
  const opened: DatabaseSync[] = [];
  t.after(() => {
    for (const db of opened) if (db.isOpen) db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const open = () => {
    const db = new DatabaseSync(path);
    opened.push(db);
    return db;
  };
  return { path, open };
}

const saved = (db: DatabaseSync) => ({
  requests: db.prepare('SELECT * FROM inventory_bound_requests ORDER BY id').all(),
  actions: db.prepare('SELECT * FROM inventory_actions ORDER BY request_id').all(),
});

test('a retry after a lost reply and restart returns the same request', (t) => {
  const { open } = database(t);
  let db = open();
  const id = prepareOnce(db, 'owner', target, input, action);
  // The commit succeeded, but the browser never received this ID.
  db.close();
  db = open();
  const reordered = { trials: input.trials, stock: input.stock, seed: input.seed };
  assert.equal(prepareOnce(db, 'owner', target, reordered, action), id);
  assert.equal(saved(db).requests.length, 1);

  // A new action is a new request, and plain prepare still never deduplicates.
  assert.notEqual(prepareOnce(db, 'owner', target, input, 'action-2'), id);
  assert.notEqual(
    prepare(db, 'owner', target, input),
    prepare(db, 'owner', target, input),
  );
  assert.equal(saved(db).requests.length, 4);
});

test('a used action never moves to different content or a new target', (t) => {
  const db = database(t).open();
  const id = prepareOnce(db, 'owner', target, input, action);
  const before = saved(db);
  const conflicts = [
    { target, input: { ...input, seed: 42 } },
    { target, input: { ...input, stock: 301 } },
    { target, input: { ...input, trials: 1 } },
    { target: { ...target, project: 'other' }, input },
    { target: { ...target, environment: 'staging' }, input },
    { target: { ...target, inventoryVersion: 'version-2' }, input },
    { target: { ...target, budgetRevision: 'budget-2' }, input },
  ];
  for (const conflict of conflicts) {
    assert.throws(
      () => prepareOnce(db, 'owner', conflict.target, conflict.input, action),
      /Action already used/,
    );
    assert.equal(db.isTransaction, false);
  }
  assert.deepEqual(saved(db), before);
  assert.equal(prepareOnce(db, 'owner', target, input, action), id);

  // Removing the saved request does not make its action ID available again.
  db.prepare('DELETE FROM inventory_bound_requests WHERE id = ?').run(id);
  assert.throws(
    () => prepareOnce(db, 'owner', target, input, action),
    /Action already used/,
  );
  assert.deepEqual(saved(db), { requests: [], actions: before.actions });
});

test('invalid values are refused before anything is written', (t) => {
  const db = database(t).open();
  const invalid: unknown[] = [undefined, '', ' ', 'a b', 'start/again', 'a'.repeat(101)];
  for (const key of invalid)
    assert.throws(() => prepareOnce(db, 'owner', target, input, key as string));
  assert.throws(() => prepareOnce(db, '', target, input, action), /Sign in/);
  assert.throws(() =>
    prepareOnce(db, 'owner', { ...target, project: '' }, input, action),
  );
  assert.throws(() =>
    prepareOnce(db, 'owner', target, { ...input, extra: 1 }, action),
  );
  assert.deepEqual(db.prepare('SELECT * FROM sqlite_schema').all(), []);
});

test('two owners can use the same action ID without seeing each other', (t) => {
  const db = database(t).open();
  const otherInput = { ...input, stock: 301 };
  const first = prepareOnce(db, 'owner', target, input, action);
  const second = prepareOnce(db, 'other', target, otherInput, action);
  assert.notEqual(first, second);
  assert.equal(prepareOnce(db, 'owner', target, input, action), first);
  assert.equal(prepareOnce(db, 'other', target, otherInput, action), second);
  assert.throws(
    () => inventoryRequest(db, jobs, 'other', first, () => target),
    /unavailable/,
  );
});

test('concurrent callers on separate connections share one request', async (t) => {
  const { path, open } = database(t);
  // Each thread opens its own connection, then waits for the start message.
  const script = `
    const { parentPort, workerData } = require('node:worker_threads');
    const { DatabaseSync } = require('node:sqlite');
    import(workerData.module).then(({ prepareOnce }) => {
      const { path, target, input, action } = workerData;
      const db = new DatabaseSync(path, { timeout: 10000 });
      parentPort.once('message', () => {
        const id = prepareOnce(db, 'owner', target, input, action);
        db.close();
        parentPort.postMessage(id);
      });
      parentPort.postMessage('ready');
    });
  `;
  const module = new URL('./inventory-tools.ts', import.meta.url).href;
  const workers = Array.from(
    { length: 4 },
    () =>
      new Worker(script, {
        eval: true,
        workerData: { module, path, target, input, action },
      }),
  );
  t.after(() => Promise.all(workers.map((worker) => worker.terminate())));
  const replies = () =>
    Promise.all(
      workers.map(async (worker) => (await once(worker, 'message'))[0]),
    );
  assert.deepEqual(await replies(), ['ready', 'ready', 'ready', 'ready']);
  const results = replies();
  for (const worker of workers) worker.postMessage('start');
  const ids = await results;
  assert.equal(new Set(ids).size, 1);

  const db = open();
  assert.equal(prepareOnce(db, 'owner', target, input, action), ids[0]);
  assert.equal(saved(db).requests.length, 1);
});

test('a locked database refuses cleanly and can be retried', (t) => {
  const { open } = database(t);
  const holder = open();
  const db = open();
  holder.exec('BEGIN IMMEDIATE');
  assert.throws(() => prepareOnce(db, 'owner', target, input, action), /locked/);
  assert.equal(db.isTransaction, false);
  assert.equal(holder.isTransaction, true);
  holder.exec('COMMIT');
  const id = prepareOnce(db, 'owner', target, input, action);
  assert.equal(prepareOnce(holder, 'owner', target, input, action), id);
});

test('existing rows and pending approvals survive, and nothing is replayed', async (t) => {
  const { open } = database(t);
  let db = open();
  const posts: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    assert.equal(init.method, 'POST');
    posts.push(new Headers(init.headers).get('idempotency-key')!);
    return Response.json({
      job: 'inventory',
      versionId: target.inventoryVersion,
      id: 'run_' + String(posts.length).repeat(32),
      status: 'queued',
    });
  });
  const request = (id: string) =>
    inventoryRequest(db, jobs, 'owner', id, () => target);

  // A database from before prepareOnce, with an approval still open.
  db.exec(`CREATE TABLE inventory_requests (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, payload TEXT NOT NULL,
    attempted INTEGER NOT NULL DEFAULT 0, run_id TEXT UNIQUE
  )`);
  db.prepare(
    'INSERT INTO inventory_requests (id, owner, payload) VALUES (?, ?, ?)',
  ).run('legacy', 'owner', JSON.stringify(input));
  const existing = prepare(db, 'owner', target, input);
  const resumeExisting = await propose(request(existing));
  const unbound = () => db.prepare('SELECT * FROM inventory_requests').all();
  const bound = () =>
    db.prepare('SELECT * FROM inventory_bound_requests WHERE id = ?').get(existing);
  const before = { unbound: unbound(), bound: bound() };

  const id = prepareOnce(db, 'owner', target, input, action);
  assert.notEqual(id, existing);
  const resume = await propose(request(id));
  db.close();
  db = open();
  assert.equal(prepareOnce(db, 'owner', target, input, action), id);
  assert.deepEqual({ unbound: unbound(), bound: bound() }, before);
  assert.throws(() => request('legacy'), /unavailable/);
  assert.deepEqual(posts, []);

  // Both pending approvals still work, once each.
  assert.match(await resumeExisting(true, existing, request(existing)), /accepted/);
  assert.match(await resume(true, id, request(id)), /accepted/);
  // A late retry finds the submitted request without sending or resetting it.
  const submitted = saved(db);
  assert.equal(prepareOnce(db, 'owner', target, input, action), id);
  assert.deepEqual(saved(db), submitted);
  assert.deepEqual(posts, [existing, id]);
});

test('only its own transaction is rolled back', (t) => {
  const db = database(t).open();
  db.exec('CREATE TABLE notes (body TEXT)');
  db.exec('BEGIN');
  db.exec("INSERT INTO notes VALUES ('caller')");
  assert.throws(
    () => prepareOnce(db, 'owner', target, input, action),
    /Autocommit required/,
  );
  assert.equal(db.isTransaction, true);
  db.exec('COMMIT');
  assert.equal(db.prepare('SELECT body FROM notes').get()?.body, 'caller');

  // If saving the action fails, its new request is rolled back too.
  prepareOnce(db, 'owner', target, input, action);
  const before = saved(db);
  db.exec(`CREATE TRIGGER refuse BEFORE INSERT ON inventory_actions
    BEGIN SELECT RAISE(ABORT, 'refused'); END`);
  assert.throws(
    () => prepareOnce(db, 'owner', target, input, 'action-2'),
    /refused/,
  );
  assert.equal(db.isTransaction, false);
  assert.deepEqual(saved(db), before);
});
