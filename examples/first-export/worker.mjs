// Node 24.24+. One process saves an export request, a separate process does the
// work and SQLite keeps both. Synthetic data, no packages, network or account.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const file = "first-export.sqlite"; // In the directory you run this from.
const rowCount = 100_000;
const idPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;

const usage = `Usage:
  node worker.mjs request ID YYYY-MM  Save an export, or recover the one with this ID
  node worker.mjs work ID             Build the CSV and save it
  node worker.mjs work-next           Finish the oldest pending export
  node worker.mjs status ID           Print pending or succeeded as JSON
  node worker.mjs summary             Print pending and completed counts as JSON
  node worker.mjs csv ID              Write the finished CSV to stdout
  node worker.mjs --help              Print this help

ID is 1 to 64 letters, digits, dots, underscores or hyphens, starting with a
letter or digit. Reuse it when you retry. Data is saved in ./${file}.

Run work-next from this directory until it returns {"status":"idle"}.

Exit codes: 0 success, 1 failed, 2 bad arguments
`;

/**
 * The calculation, kept apart from storage so you can replace or move it.
 * The same input always returns the same CSV, which makes repeating it safe.
 * @param {string} month
 * @param {number} [rows] Number of candidate rows before filtering
 */
export function buildExport(month, rows = rowCount) {
  const lines = ["account,month,row,total_cents"];
  for (let i = 0; i < rows; i++) lines.push(`alice,${month},${i},${(17 * i) % 997}`);
  // Keep one entry per record. Count what we emitted, excluding the header.
  return { csv: lines.join("\n") + "\n", rows: lines.length - 1 };
}

// Callers that only need the CSV can keep using the string helper.
export function buildCsv(month, rows) {
  return buildExport(month, rows).csv;
}

function readStatus(db, id) {
  const saved = db.prepare("SELECT month, rows, bytes, sha256 FROM exports WHERE id = ?").get(id);
  if (!saved) throw Error(`No export has the ID ${id}. Save it with request first.`);
  const { month, rows, bytes, sha256 } = saved;
  if (sha256 === null) return { id, month, status: "pending" };
  return { id, month, status: "succeeded", rows, bytes, sha256 };
}

function saveRequest(db, id, month) {
  db.prepare("INSERT INTO exports (id, month) VALUES (?, ?) ON CONFLICT(id) DO NOTHING").run(id, month);
  const saved = readStatus(db, id);
  if (saved.month !== month) {
    throw Error(`${id} is already saved for ${saved.month}. Use a new ID for ${month}.`);
  }
}

function finishExport(db, id) {
  const saved = readStatus(db, id);
  if (saved.status === "succeeded") return;
  const { csv, rows } = buildExport(saved.month);
  const sha256 = createHash("sha256").update(csv).digest("hex");
  // Two workers can both get this far. The first commit wins and the other
  // changes nothing, so the work may repeat but only one result is saved.
  db.prepare(
    "UPDATE exports SET rows = ?, bytes = ?, sha256 = ?, csv = ? WHERE id = ? AND sha256 IS NULL",
  ).run(rows, Buffer.byteLength(csv), sha256, csv, id);
}

// Selection does not reserve the row. If two workers pick the same ID,
// finishExport still saves only one result.
function nextPendingId(db) {
  return db.prepare("SELECT id FROM exports WHERE sha256 IS NULL ORDER BY rowid LIMIT 1").get()?.id;
}

function readCsv(db, id) {
  if (readStatus(db, id).status === "pending") throw Error(`${id} is pending. Finish it with work first.`);
  return db.prepare("SELECT csv FROM exports WHERE id = ?").get(id).csv;
}

function run(command, id, month) {
  // Only request creates the database. Elsewhere a missing file is a mistake.
  if (command !== "request" && !existsSync(file)) {
    throw Error(`No ${file} in this directory. Save an export with request first.`);
  }
  const db = new DatabaseSync(file, {
    timeout: 5_000,
    readOnly: command === "status" || command === "csv" || command === "summary",
  });
  try {
    if (command === "request") db.exec(`CREATE TABLE IF NOT EXISTS exports (
      id TEXT PRIMARY KEY, month TEXT NOT NULL,
      rows INTEGER, bytes INTEGER, sha256 TEXT, csv TEXT
    )`);
    if (command === "summary") {
      // Count one snapshot. A partial export must not look like a finished one.
      const totals = db.prepare(`SELECT
        count(*) FILTER (WHERE sha256 IS NULL AND csv IS NULL AND rows IS NULL AND bytes IS NULL) AS pending,
        count(*) FILTER (WHERE sha256 IS NOT NULL AND csv IS NOT NULL AND rows IS NOT NULL AND bytes IS NOT NULL) AS completed
        FROM exports WHERE id IS NOT NULL AND month IS NOT NULL
        HAVING pending + completed = (SELECT count(*) FROM exports)`).get();
      if (!totals) throw Error("Inconsistent queue.");
      return JSON.stringify(totals) + "\n";
    }
    if (command === "csv") return readCsv(db, id);
    if (command === "request") saveRequest(db, id, month);
    if (command === "work-next") {
      id = nextPendingId(db);
      if (id === undefined) return JSON.stringify({ status: "idle" }) + "\n";
    }
    if (command === "work" || command === "work-next") finishExport(db, id);
    return JSON.stringify(readStatus(db, id)) + "\n";
  } finally {
    db.close();
  }
}

function validArgs(args) {
  const [command, id, month] = args;
  if (command === "request") return args.length === 3 && idPattern.test(id) && monthPattern.test(month);
  if (command === "work-next" || command === "summary") return args.length === 1;
  return ["work", "status", "csv"].includes(command) && args.length === 2 && idPattern.test(id);
}

// Importing this file, as the test does, runs nothing.
if (import.meta.main) {
  const args = process.argv.slice(2);
  process.umask(0o077); // New files are readable only by you.
  process.stdout.on("error", () => {
    // The reader went away. Anything already committed is still in SQLite.
    console.error("The output was not delivered. It is safe to run the same command again.");
    process.exitCode = 1;
  });
  if (args.length === 1 && args[0] === "--help") {
    process.stdout.write(usage);
  } else if (!validArgs(args)) {
    console.error(`Unexpected arguments.\n\n${usage}`);
    process.exitCode = 2;
  } else {
    try {
      process.stdout.write(run(...args));
    } catch (error) {
      console.error(args[0] === "summary"
        ? "Failed: Cannot read the export queue. Check first-export.sqlite in this directory."
        : `Failed: ${error.message}`);
      process.exitCode = 1;
    }
  }
}
