// One trusted local importer and an immutable, app-staged ID.csv beside this file.
import { execFileSync } from "node:child_process";
import { createHash, hash } from "node:crypto";
import { open } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { parse } from "csv-parse";
import { applyImport, requestImport } from "../app.mjs";

const worker = fileURLToPath(new URL("../first-job/worker.mjs", import.meta.url));
const header = ["invoice_id", "amount_cents", "note"];
class Problem extends Error {}

// Keep the original file in place. Recheck the bytes on every restart.
async function fingerprint(file) {
  const stat = await file.stat({ bigint: true });
  const size = Number(stat.size);
  if (!stat.isFile() || !size || size > 64 * 1024 * 1024) throw new Problem("Expected a nonempty file up to 64 MiB.");
  const digest = createHash("sha256");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  for await (const chunk of file.createReadStream({ start: 0, end: size - 1, autoClose: false })) {
    decoder.decode(chunk, { stream: true });
    digest.update(chunk);
  }
  decoder.decode();
  const check = async () => {
    if ((await file.stat({ bigint: true })).ctimeNs !== stat.ctimeNs) {
      throw new Problem("File changed during import. Restore the original file.");
    }
  };
  await check();
  return { size, digest: digest.digest("hex"), check };
}

async function saveBatch(state, lines) {
  // A crash after apply but before checkpointing must find the same batch.
  const batch = hash("sha256", `invoices-v1:${state.digest}:${state.offset}`);
  const input = Buffer.from("invoice_id,amount_cents\n" + lines.join("\n") + "\n");
  const saved = await requestImport(batch, input);
  if (saved.status === "pending") {
    execFileSync(process.execPath, [worker, "work-next", "--id", batch], {
      env: {}, stdio: "ignore", timeout: 30_000,
    });
  }
  const result = saved.status === "imported" ? saved : await applyImport(batch);
  if (result.status === "rejected") {
    throw new Problem(`Rejected data record ${state.rows + result.line - 1}: ${result.error}`);
  }
  if (result.status !== "imported" || result.rows !== lines.length) throw new Problem("Unconfirmed batch.");
}

async function work(file, db, state, once, check) {
  const start = state.offset;
  let width = state.width;
  const lines = [];
  const pause = new Error();
  async function commit(offset) {
    await check();
    await saveBatch(state, lines);
    const update = db.prepare(`UPDATE uploads SET offset = ?, rows = rows + ?, width = ?
      WHERE id = ? AND offset = ?`).run(offset, lines.length, width, state.id, state.offset);
    if (!update.changes) throw new Problem("Checkpoint moved. Stop and check status.");
    state.offset = offset;
    state.rows += lines.length;
    lines.length = 0;
  }

  try {
    await pipeline(
      file.createReadStream({ start, end: state.size - 1, autoClose: false }),
      parse({ info: true, max_record_size: 8192 }),
      async records => {
        let offset = start;
        for await (const { record, info } of records) {
          if (!width) {
            width = record.length;
            if (![2, 3].includes(width) || record.some((value, i) => value !== header[i])) {
              throw new Problem("Expected invoice_id,amount_cents and optionally note.");
            }
            continue;
          }
          if (state.rows >= 100_000) throw new Problem("Limit of 100,000 invoices reached.");
          const [id, cents] = record;
          // Only project two simple fields into the existing unquoted importer.
          if (record.length !== width || id.length > 32 || cents.length > 9 || /[,\r\n\0]/.test(id + cents)) {
            throw new Problem(`Invalid data record ${state.rows + lines.length + 1}.`);
          }
          lines.push(`${id},${cents}`);
          // The parser can read ahead. Keep the position of this complete record.
          offset = start + info.bytes;
          if (lines.length === 500) {
            await commit(offset);
            if (once) throw pause;
          }
        }
        if (lines.length) await commit(offset);
        if (!state.rows) throw new Problem("Expected at least one invoice.");
      },
    );
  } catch (error) {
    if (error === pause) return;
    if (error.code?.startsWith("CSV_")) throw new Problem("Invalid CSV. Check the format and record size.");
    throw error;
  }
}

async function main([command, id, flag, ...extra]) {
  const once = command === "work" && flag === "--once";
  if (!["request", "status", "work"].includes(command) || !/^[a-z0-9_-]{1,48}$/.test(id ?? "") ||
      (flag !== undefined && !once) || extra.length) {
    throw new Problem("Use request ID, status ID or work ID [--once].");
  }
  const db = new DatabaseSync(new URL("./progress.sqlite", import.meta.url), { readOnly: command === "status" });
  let file;
  try {
    if (command === "request") db.exec(`CREATE TABLE IF NOT EXISTS uploads (
      id TEXT PRIMARY KEY, digest TEXT NOT NULL, size INTEGER NOT NULL,
      offset INTEGER DEFAULT 0, rows INTEGER DEFAULT 0, width INTEGER DEFAULT 0
    ) STRICT`);
    if (command !== "status") {
      file = await open(new URL(`./${id}.csv`, import.meta.url), "r");
      const { digest, size, check } = await fingerprint(file);
      if (command === "request") {
        db.prepare("INSERT INTO uploads(id,digest,size) VALUES (?,?,?) ON CONFLICT(id) DO NOTHING")
          .run(id, digest, size);
      }
      const state = db.prepare("SELECT * FROM uploads WHERE id = ?").get(id);
      if (!state) throw new Problem("Unknown upload.");
      if (state.digest !== digest) throw new Problem("Snapshot changed. Restore the original file.");
      if (command === "work" && state.offset < size) await work(file, db, state, once, check);
    }
    const row = db.prepare("SELECT rows, offset, size FROM uploads WHERE id = ?").get(id);
    if (!row) throw new Problem("Unknown upload.");
    const status = row.offset === row.size ? "imported" : row.offset ? "partial" : "pending";
    return { id, status, ...row };
  } finally {
    db.close();
    await file?.close();
  }
}

process.umask(0o077);
try {
  console.log(JSON.stringify(await main(process.argv.slice(2))));
} catch (error) {
  console.error(error instanceof Problem ? error.message : "Check the staged file, worker, invoice conflicts and saved status.");
  process.exitCode = 1;
}
