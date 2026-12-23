import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Jobs } from '@primitivesystemsdev/sdk';

let db;
function store() {
  if (!db) {
    db = new DatabaseSync(process.env.DEMO_DB);
    db.exec(`
      CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, owner TEXT UNIQUE);
      CREATE TABLE IF NOT EXISTS plans(
        owner TEXT PRIMARY KEY, request TEXT UNIQUE, snapshot TEXT, input TEXT, run TEXT
      );
    `);
  }
  return db;
}

// Each demo sign-in creates a different synthetic user. Only the token leaves the server.
export function owner(cookies) {
  const token = cookies.get('reorder-session') ?? '';
  return store().prepare('SELECT owner FROM sessions WHERE token=?').get(token)?.owner;
}

export function signIn(cookies) {
  if (owner(cookies)) return;
  const token = randomUUID();
  store().prepare('INSERT INTO sessions VALUES (?, ?)').run(token, randomUUID());
  cookies.set('reorder-session', token, {
    path: '/', httpOnly: true, sameSite: 'strict', secure: false
  });
}

export function plan(user) {
  return store().prepare('SELECT * FROM plans WHERE owner=?').get(user);
}

// Same synthetic demand as worker-pilot/reorder/compare.mjs.
export function reserve(user, snapshot) {
  let seed = 817;
  const demand = Array.from({ length: 256 * 192 }, (_, i) => {
    if (snapshot === 'sparse') return i < 240 * 192 ? 0 : 15;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed >>> 28;
  });
  return store().prepare(`
    INSERT INTO plans(owner, request, snapshot, input) VALUES (?, ?, ?, ?)
    ON CONFLICT(owner) DO NOTHING RETURNING *
  `).get(user, randomUUID(), snapshot, JSON.stringify({ demand }));
}

function jobs() {
  const port = Number(process.env.DEMO_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Start the local demo');
  return new Jobs({
    baseUrl: 'http://127.0.0.1:' + port, apiKey: process.env.DEMO_TOKEN, retries: 0
  });
}

export async function submit(row) {
  if (row.run) return;
  try {
    const run = await jobs().runs.create('reorder', {
      input: JSON.parse(row.input), idempotencyKey: 'reorder/' + row.request
    });
    if (run.job !== 'reorder' || typeof run.id !== 'string' || !/^run_[a-f0-9]{32}$/.test(run.id)) return;
    store().prepare('UPDATE plans SET run=? WHERE owner=? AND request=? AND run IS NULL')
      .run(run.id, row.owner, row.request);
  } catch {
    // A lost response leaves this request unresolved. Keep the same input and key.
  }
}

export async function read(row) {
  if (!row.run) return { state: 'uncertain' };
  try {
    const run = await jobs().runs.get(row.run);
    if (run.id !== row.run || run.job !== 'reorder') return { state: 'unverified' };
    if (['queued', 'starting', 'running', 'retry_wait'].includes(run.status)) {
      return { state: 'running' };
    }
    if (run.status === 'succeeded') {
      const { trigger, lot } = run.output.best;
      if (Number.isInteger(trigger) && trigger >= 0 && trigger < 24 &&
          Number.isInteger(lot) && lot >= 10 && lot <= 41) {
        return { state: 'done', trigger, lot };
      }
    }
  } catch {
    // A failed status check never starts another job.
  }
  return { state: 'unverified' };
}
