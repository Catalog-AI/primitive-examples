// Local HTTP fixture. Issuing a label IS the committed SQLite row, so the
// provider can bind key, payload and result atomically in its own datastore.
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { identify } from "./operation.mjs";

const file = "/data/labels.db";
const db = new DatabaseSync(file);
db.exec(`
  PRAGMA synchronous = FULL;
  CREATE TABLE IF NOT EXISTS labels (
    key TEXT PRIMARY KEY, digest TEXT NOT NULL, label TEXT UNIQUE NOT NULL,
    submissions INTEGER NOT NULL DEFAULT 1, lookups INTEGER NOT NULL DEFAULT 0
  ) STRICT
`);

const submit = `
  INSERT INTO labels(key, digest, label) VALUES (?, ?, ?)
  ON CONFLICT(key) DO UPDATE SET submissions = submissions + 1
  RETURNING *
`;
const lookup = db.prepare("UPDATE labels SET lookups = lookups + 1 WHERE key = ? RETURNING *");
const audit = db.prepare("SELECT * FROM labels WHERE key = ?");

createServer(async (req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };
  try {
    if (req.url === "/ready") return send(200, {});
    const key = req.headers["idempotency-key"];
    if (!key) return send(400, {});
    if (req.method === "GET" && req.url === "/audit") return send(200, audit.get(key) ?? null);
    if (req.method === "GET" && req.url === "/labels") {
      const row = lookup.get(key);
      return row ? send(200, row) : send(404, {});
    }
    if (req.method !== "POST" || req.url !== "/labels") return send(404, {});
    let body = "";
    for await (const part of req) {
      body += part;
      if (body.length > 1024) return send(413, {});
    }
    const input = JSON.parse(body);
    const operation = identify(input);
    if (operation.key !== key) return send(400, {});
    // The read side must see a committed receipt after the writer closes.
    const writer = new DatabaseSync(file);
    let receipt;
    try {
      writer.exec("PRAGMA synchronous = FULL");
      receipt = writer.prepare(submit).get(key, operation.digest, randomUUID());
    } finally {
      writer.close();
    }
    if (receipt.digest !== operation.digest) return send(409, {});
    // Inject the failure only after SQLite committed the first label.
    if (input.shipment === "lost-reply" && receipt.submissions === 1) return res.destroy();
    send(200, receipt);
  } catch {
    send(400, {});
  }
}).listen(8080);
