import { hash } from "node:crypto";
import express from "express";

// Mount after authentication. The application owns the SQLite connection.
export function exportRouter(db, canExport = () => true) {
  // Keep the schema compatible with the pinned first-worker starter.
  db.exec(`CREATE TABLE IF NOT EXISTS exports (
    id TEXT PRIMARY KEY, month TEXT NOT NULL,
    rows INTEGER, bytes INTEGER, sha256 TEXT, csv TEXT
  )`);
  const save = db.prepare("INSERT INTO exports (id, month) VALUES (?, ?) ON CONFLICT(id) DO NOTHING");
  const read = db.prepare("SELECT month, rows, bytes, sha256 FROM exports WHERE id = ?");
  // One SELECT keeps the receipt and the stored bytes in the same snapshot.
  const file = db.prepare("SELECT month, bytes, sha256, CAST(csv AS BLOB) AS csv FROM exports WHERE id = ?");

  const router = express.Router();
  router.use((req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    const owner = req.user?.id;
    if (typeof owner !== "string" || !owner) return res.sendStatus(401);
    res.locals.exportOwner = owner;
    next();
  });

  router.param("key", (req, res, next, key) => {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(key)) return res.sendStatus(400);
    // Map each user's key into the worker's single 64-character ID space.
    res.locals.exportId = hash("sha256", JSON.stringify([res.locals.exportOwner, key]));
    next();
  });

  // Check current access even if this user already has a receipt.
  async function requireAccess(req, res, next) {
    let allowed;
    try {
      allowed = await canExport(res.locals.exportOwner);
    } catch {
      return res.set("Retry-After", "1").sendStatus(503);
    }
    if (allowed !== true) return res.sendStatus(403);

    // A transaction could start while reading the body or awaiting permission.
    // Keep the transaction check and the following SQLite calls synchronous.
    if (db.isTransaction) return res.set("Retry-After", "1").sendStatus(503);
    next();
  }

  function receipt(row) {
    if (row.sha256 === null) return { status: "pending", month: row.month };
    return { status: "succeeded", ...row };
  }

  router.put("/:key", express.json({ limit: "1kb" }), requireAccess, (req, res) => {
    const month = req.body?.month;
    if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
        Object.keys(req.body).length !== 1) return res.sendStatus(400);

    const id = res.locals.exportId;
    save.run(id, month);
    const row = read.get(id);
    if (row.month !== month) return res.sendStatus(409);
    res.location(`${req.baseUrl}/${req.params.key}`);
    res.status(row.sha256 === null ? 202 : 200).json(receipt(row));
  });

  router.get("/:key", requireAccess, (req, res) => {
    const row = read.get(res.locals.exportId);
    if (!row) return res.sendStatus(404);
    res.json(receipt(row));
  });

  router.get("/:key/file", requireAccess, (req, res) => {
    const row = file.get(res.locals.exportId);
    if (!row) return res.sendStatus(404);
    if (row.sha256 === null) return res.sendStatus(409);
    // Never send a file that contradicts the receipt from the status route.
    if (row.csv?.byteLength !== row.bytes || hash("sha256", row.csv) !== row.sha256) return res.sendStatus(500);
    // Wrap the checked bytes in a Buffer view. Express would copy a Uint8Array.
    const body = Buffer.from(row.csv.buffer, row.csv.byteOffset, row.csv.byteLength);
    res.attachment(`export-${row.month}.csv`).type("text/csv").send(body);
  });

  // Another process may hold SQLite's write lock. Don't block the event loop
  // waiting for it. The caller can retry with the same key.
  router.use((error, req, res, next) => {
    if (error.code !== "ERR_SQLITE_ERROR" || error.errcode !== 5) return next(error);
    res.set("Retry-After", "1").sendStatus(503);
  });

  return router;
}
