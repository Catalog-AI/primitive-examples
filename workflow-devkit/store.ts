import { DatabaseSync } from "node:sqlite";

// A fresh connection per operation makes the handoff between steps explicit.
// This local exercise shares one machine. Use a shared database across hosts.
export function withStore<T>(use: (db: DatabaseSync) => T): T {
  const path = process.env.INVENTORY_TEST_DB;
  if (!path) throw new Error("Missing local test database");
  const db = new DatabaseSync(path);
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS requests (
      owner TEXT NOT NULL, request TEXT NOT NULL, stock INTEGER NOT NULL,
      ticket TEXT PRIMARY KEY, created INTEGER NOT NULL, workflow TEXT, receipt TEXT,
      UNIQUE(owner, request)
    ) STRICT`);
    return use(db);
  } finally {
    db.close();
  }
}

export function find(owner: string, request: string) {
  return withStore(db => db.prepare(
    "SELECT stock, workflow, receipt FROM requests WHERE owner = ? AND request = ?"
  ).get(owner, request)) as {
    stock: number;
    workflow: string | null;
    receipt: string | null;
  } | undefined;
}
