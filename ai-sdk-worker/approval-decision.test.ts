import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test, { type TestContext } from 'node:test';
import { Jobs } from '@primitivesystemsdev/sdk';
import { input, target } from './approval-fixture.ts';
import { inventoryRequest, prepare, type Target } from './inventory-tools.ts';

type Bound = ReturnType<typeof inventoryRequest>;
type Args = Parameters<Bound['settings']>;
const jobs = new Jobs({ baseUrl: 'http://127.0.0.1:4310', apiKey: 'synthetic', retries: 0 });
const bind = (db: DatabaseSync, id: string, owner = 'owner', live = () => target) =>
  inventoryRequest(db, jobs, owner, id, live);

async function execute(settings: ReturnType<Bound['settings']>) {
  await settings.tools.submitInventory.execute!(input, { toolCallId: 'call1', messages: [], context: {} });
}

function setup(t: TestContext, loseReply = false) {
  const dir = mkdtempSync(join(tmpdir(), 'approval-decision-'));
  const opened: DatabaseSync[] = [];
  const close = () => opened.splice(0).forEach((db) => db.close());
  t.after(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });
  const connect = () => {
    const db = new DatabaseSync(join(dir, 'requests.db'));
    opened.push(db);
    return db;
  };
  const posts: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const run = { job: 'inventory', versionId: target.inventoryVersion };
    if (init.method !== 'POST')
      return Response.json({ ...run, id: url.split('/').at(-1), status: 'running', output: null });
    posts.push(new Headers(init.headers).get('idempotency-key')!);
    if (loseReply) throw new Error('reply lost');
    return Response.json({ ...run, id: 'run_' + String(posts.length).repeat(32), status: 'queued' });
  });
  // A refusal must not silently reach the provider.
  const send = async (request: Bound, ...args: Args) => {
    const before = posts.length;
    await execute(request.settings(...args));
    return posts.slice(before);
  };
  return { connect, close, posts, send };
}

test('only the matching approved offer can post', async (t) => {
  const { connect, posts, send } = setup(t);
  const db = connect();
  const id = prepare(db, 'owner', target, input);
  const request = bind(db, id);
  assert.throws(() => request.decide('approval-1', true));
  const early = request.settings(id);
  assert.equal(request.offer('approval-1'), 'pending');
  assert.equal(bind(connect(), id).offer('approval-1'), 'pending');
  // Legacy settings created before the offer cannot bypass it either.
  await execute(early);
  assert.deepEqual(posts, []);
  assert.deepEqual(await send(request, id, 'approval-1'), []);

  assert.equal(request.decide('approval-1', true), 'approved');
  assert.equal(request.decide('approval-1', true), 'approved');
  assert.equal(request.offer('approval-1'), 'approved');
  assert.throws(() => request.offer('approval-2'));
  assert.throws(() => request.decide('approval-2', true));
  assert.throws(() => request.decide('approval-1', false));
  const wrong: Args[] = [[id], [id, ''], [id, 'approval-2'], [undefined, 'approval-1'], ['other', 'approval-1']];
  for (const args of wrong) assert.deepEqual(await send(request, ...args), []);
  assert.deepEqual(await request.status(), { state: 'not_sent' });
  assert.deepEqual(await send(request, id, 'approval-1'), [id]);
  assert.deepEqual(await request.status(), { state: 'running' });
});

test('no is terminal across connections and reopen', async (t) => {
  const { connect, close, send } = setup(t);
  const db = connect();
  const id = prepare(db, 'owner', target, input);
  const first = bind(db, id);
  const second = bind(connect(), id);
  assert.equal(first.offer('approval-1'), 'pending');
  assert.equal(second.decide('approval-1', false), 'denied');
  assert.throws(() => first.decide('approval-1', true));
  close();
  const request = bind(connect(), id);
  assert.equal(request.decide('approval-1', false), 'denied');
  assert.throws(() => request.decide('approval-1', true));
  assert.throws(() => request.offer('approval-2'));
  for (const args of [[id], [id, 'approval-1'], [id, 'approval-2']] as Args[])
    assert.deepEqual(await send(request, ...args), []);
  assert.deepEqual(await request.status(), { state: 'not_sent' });
});

test('an approval ID belongs to one request, whoever the owner is', async (t) => {
  const { connect, send, posts } = setup(t);
  const db = connect();
  const second = connect();
  for (const owner of ['owner', 'other']) {
    const approval = `approval-${owner}`;
    const request = bind(db, prepare(db, 'owner', target, input));
    const otherId = prepare(second, owner, target, input);
    const other = bind(second, otherId, owner);
    assert.equal(request.offer(approval), 'pending');
    assert.throws(() => other.offer(approval));
    assert.throws(() => other.decide(approval, true));
    assert.equal(request.offer(approval), 'pending');
    assert.equal(request.decide(approval, true), 'approved');
    // An explicit ID never falls back to legacy, even when it is empty.
    for (const explicit of [approval, 'unregistered', ''])
      assert.deepEqual(await send(other, otherId, explicit), []);
    assert.deepEqual(await other.status(), { state: 'not_sent' });
    // The refused offer saved nothing, so legacy approval still works.
    assert.deepEqual(await send(other, otherId), [otherId]);
  }
});

test('changed targets, empty IDs and open transactions change nothing', async (t) => {
  const { connect, send, posts } = setup(t);
  const db = connect();
  let current: Target = target;
  for (const key of ['project', 'environment', 'inventoryVersion', 'budgetRevision'] as const) {
    const approval = `approval-${key}`;
    const id = prepare(db, 'owner', target, input);
    const request = bind(db, id, 'owner', () => current);
    const refuse = () => {
      assert.throws(() => request.offer(approval));
      assert.throws(() => request.decide(approval, true));
    };
    current = { ...target, [key]: 'changed' };
    refuse();
    current = target;
    assert.throws(() => request.offer(''));
    assert.equal(request.offer(approval), 'pending');
    assert.throws(() => request.decide('', true));
    assert.throws(() => request.decide(approval, 'false' as unknown as boolean));
    assert.throws(() => bind(db, id, 'different-owner'));
    db.exec('BEGIN');
    refuse();
    assert.equal(db.isTransaction, true);
    db.exec('ROLLBACK');
    current = { ...target, [key]: 'changed' };
    refuse();
    current = target;
    assert.equal(request.offer(approval), 'pending');
    assert.equal(request.decide(approval, true), 'approved');
    current = { ...target, [key]: 'changed' };
    if (key === 'project' || key === 'environment') {
      await assert.rejects(send(request, id, approval), /Request unavailable/);
    } else {
      assert.deepEqual(await send(request, id, approval), []);
    }
    assert.deepEqual(posts, []);
    current = target;
    assert.deepEqual(await request.status(), { state: 'not_sent' });
  }
});

test('concurrent continuations never repeat an ambiguous POST', async (t) => {
  const { connect, close, posts, send } = setup(t, true);
  const db = connect();
  const id = prepare(db, 'owner', target, input);
  const first = bind(db, id);
  const second = bind(connect(), id);
  first.offer('approval-1');
  second.decide('approval-1', true);
  await Promise.all([first, second, first].map((request) => send(request, id, 'approval-1')));
  assert.deepEqual(posts, [id]);
  close();
  const request = bind(connect(), id);
  assert.throws(() => request.decide('approval-1', false));
  for (const args of [[id, 'approval-1'], [id]] as Args[])
    assert.deepEqual(await send(request, ...args), []);
  assert.deepEqual(await request.status(), { state: 'submission_unknown' });
});