import { hash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { H3Event } from "h3";
import { Jobs } from "@primitivesystemsdev/sdk";

export function jobs() {
  const port = process.env.AUDIT_FIXTURE_PORT;
  if (!port || !/^\d{1,5}$/.test(port)) throw createError({ statusCode: 503 });
  return new Jobs({
    baseUrl: `http://127.0.0.1:${port}`,
    apiKey: "fixture-only",
    retries: 0,
    timeoutMs: 2500,
  });
}

export function store<T>(fn: (db: DatabaseSync) => T): T {
  const path = process.env.AUDIT_FIXTURE_DB;
  if (!path) throw createError({ statusCode: 503 });
  const db = new DatabaseSync(path);
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS sessions (owner TEXT PRIMARY KEY) STRICT;
      CREATE TABLE IF NOT EXISTS audits (
      owner TEXT PRIMARY KEY, id TEXT UNIQUE NOT NULL, ticket TEXT UNIQUE NOT NULL,
      snapshot TEXT NOT NULL, created INTEGER NOT NULL, receipt TEXT
    ) STRICT`);
    return fn(db);
  } finally {
    db.close();
  }
}

export function owner(event: H3Event) {
  setResponseHeader(event, "Cache-Control", "private, no-store");
  const session = getCookie(event, "audit_session");
  const key = session && hash("sha256", session);
  if (!key || !store(db => db.prepare("SELECT 1 FROM sessions WHERE owner = ?").get(key)))
    throw createError({ statusCode: 401 });
  return key;
}

type Audit = { id: string; ticket: string; snapshot: string; created: number; receipt: string | null };

// Exactly one immutable price snapshot per demo session.
export function reserve(session: string): Audit {
  return store((db) => {
    const header = "sku,price\n";
    const snapshot = JSON.stringify({
      currency: "USD",
      catalog: header + "mug,9.99\nbowl,6.00\n",
      feed: header + "mug,8.99\nbowl,6.00\n",
    });
    db.prepare(`INSERT INTO audits (owner, id, ticket, snapshot, created)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(owner) DO NOTHING`)
      .run(session, randomUUID(), randomUUID(), snapshot, Date.now());
    return db.prepare("SELECT * FROM audits WHERE owner = ?").get(session) as Audit;
  });
}
