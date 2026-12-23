import { isUtf8 } from "node:buffer";
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { readJobResult, readJobStatus, requestJob } from "./first-job/client.mjs";

const file = new URL("./billing.sqlite", import.meta.url);
const limit = 128 * 1024;
class Problem extends Error {}

// The queue confirms validation. Only this application's transaction confirms import.
function invoices({ id, sha256 }, rows, apply) {
  const ready = { id, status: "validated", rows: rows.length };
  if (!apply && !existsSync(file)) return ready;
  const db = new DatabaseSync(file, { readOnly: !apply, timeout: 5000 });
  try {
    if (apply) db.exec(`
      CREATE TABLE IF NOT EXISTS imports (id TEXT PRIMARY KEY, digest TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS invoices (
        invoice_id TEXT PRIMARY KEY, amount_cents INTEGER NOT NULL,
        batch TEXT NOT NULL REFERENCES imports(id)
      ) STRICT;
      BEGIN IMMEDIATE`);
    const prior = db.prepare("SELECT digest FROM imports WHERE id = ?").get(id);
    if (prior && prior.digest !== sha256) throw new Problem("This batch already imported a different result.");
    if (!prior) {
      if (!apply) return ready;
      db.prepare("INSERT INTO imports VALUES (?, ?)").run(id, sha256);
      const insert = db.prepare(`INSERT INTO invoices (invoice_id, amount_cents, batch)
        VALUES (?, ?, ?) ON CONFLICT(invoice_id) DO NOTHING`);
      for (const [invoice, cents] of rows) {
        if (!insert.run(invoice, cents, id).changes) {
          throw new Problem("An invoice already exists. No rows from this batch were added.");
        }
      }
    }
    if (apply) db.exec("COMMIT");
    return { id, status: "imported", rows: rows.length };
  } finally {
    if (db.isTransaction) db.exec("ROLLBACK");
    db.close();
  }
}

async function describe(reply, apply = false) {
  if (!reply.ok) throw new Problem("Unconfirmed request. Check the ID and retry only the original bytes.");
  const { receipt } = reply;
  if (receipt.status === "pending") {
    if (apply) throw new Problem("Still pending. Run the worker for this ID first.");
    return receipt;
  }
  const result = await readJobResult(receipt);
  if (!result.ok) throw new Problem("Could not verify the worker result.");
  const { error, line, rows } = result.value;
  if (error) return { id: receipt.id, status: "rejected", line, error };
  return invoices(receipt, rows, apply);
}

export async function requestImport(id, bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length > limit || !isUtf8(bytes) || bytes.includes(0)) {
    throw new Problem("Use at most 128 KiB of UTF-8 without NUL bytes.");
  }
  const input = Buffer.from(JSON.stringify(bytes.toString("utf8")));
  if (input.length > 262144) throw new Problem("Encoded request exceeds 256 KiB.");
  return describe(await requestJob(id, input));
}

export async function readImport(id) {
  return describe(await readJobStatus(id));
}

export async function applyImport(id) {
  return describe(await readJobStatus(id), true);
}

async function main([command, id, ...extra]) {
  if (id && !extra.length) {
    if (command === "status") return readImport(id);
    if (command === "apply") return applyImport(id);
    if (command === "request" && !process.stdin.isTTY) {
      const chunks = [];
      let size = 0;
      for await (const chunk of process.stdin) {
        size += chunk.length;
        if (size > limit) throw new Problem("CSV exceeds 128 KiB.");
        chunks.push(chunk);
      }
      return requestImport(id, Buffer.concat(chunks));
    }
  }
  throw new Problem("Use request ID < invoices.csv, status ID or apply ID.");
}

if (import.meta.main) {
  process.umask(0o077);
  try {
    const result = await main(process.argv.slice(2));
    console.log(JSON.stringify(result));
    if (result.status === "rejected") process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Problem ? error.message : "Check the saved status and the application database.");
    process.exitCode = 1;
  }
}
