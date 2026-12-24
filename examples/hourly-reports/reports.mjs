// Catch up missed hourly reports, one occurrence per command.
//   node reports.mjs save   Save the next occurrence's request in the worker queue.
//   node reports.mjs next   Confirm that request and record its finished report.
//   node reports.mjs status Read the saved reports, even if the worker is offline.
//   node reports.mjs last-input  Print the exact synthetic bytes for a local comparison.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { hash } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Cron } from "croner";

// The series names both the request IDs and this app's database. Use a new
// version if the events, schedule, input format or calculation changes.
const SERIES = "hourly-v1";
const FIRST_START = "2026-11-01T04:00:00.000Z";
const CUTOFF = "2026-11-01T06:00:00.000Z"; // Inclusive.
// Fixed data, so every process rebuilds the same request bytes. If your source
// can change, store the exact bytes before saving a request.
const EVENTS = [
  { at: "2026-11-01T04:30:00.000Z" },
  { at: "2026-11-01T05:00:00.000Z" },
  { at: "2026-11-01T05:15:00.000Z" },
];

// No callback, so Croner only calculates times. Clocks go back during this
// range. 05:00Z and 06:00Z are both 1 AM in New York.
const hourly = new Cron("0 * * * *", { timezone: "America/New_York" });

function openReports(action) {
  const file = join(import.meta.dirname, `${SERIES}.sqlite`);
  if (action !== "save" && !existsSync(file)) {
    throw new Error("Missing report history. Check the original directory. For a new run, use node reports.mjs save.");
  }
  const readOnly = action === "status" || action === "last-input";
  const db = new DatabaseSync(file, { timeout: 5000, readOnly });
  if (action === "save") db.exec(`
    CREATE TABLE IF NOT EXISTS cursor (
      slot INTEGER PRIMARY KEY CHECK (slot = 1), last_end TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS reports (
      end_utc TEXT PRIMARY KEY NOT NULL, start_utc TEXT NOT NULL,
      event_count INTEGER NOT NULL, request_id TEXT NOT NULL UNIQUE
    ) STRICT;
    INSERT OR IGNORE INTO cursor VALUES (1, '${FIRST_START}');
  `);
  return db;
}

function occurrenceAfter(start) {
  const end = hourly.nextRun(new Date(start))?.toISOString();
  // The cutoff is itself an occurrence. Stepping past it means one was skipped.
  if (!end || end <= start || end > CUTOFF) throw new Error("Unexpected next occurrence. Cursor unchanged.");
  return {
    start,
    end,
    id: `${SERIES}-${end.replaceAll(":", "-")}`,
    input: JSON.stringify({ start, end, events: EVENTS }),
  };
}

// Use the generated client to check both the ID and the exact input bytes.
// Reading local reports does not need the worker directory.
async function getReceipt(action, { id, input }) {
  if (!existsSync(new URL("./first-job/client.mjs", import.meta.url))) {
    return { id, status: "unknown" };
  }
  const { requestJobChecked, readJobStatusChecked } = await import("./first-job/client.mjs");
  const send = action === "save" ? requestJobChecked : readJobStatusChecked;
  const reply = await send(id, Buffer.from(input));
  if (reply.ok) return reply.receipt;
  return { id, status: reply.outcome === "conflict" ? "conflict" : "unknown" };
}

async function readCount(receipt) {
  const { readJobResult } = await import("./first-job/client.mjs");
  const result = await readJobResult(receipt);
  if (!result.ok) throw new Error("Could not verify the saved result. Cursor unchanged. Run next again.");
  const count = result.value?.count;
  if (!Number.isSafeInteger(count) || count < 0) throw new Error("Unexpected result. Cursor unchanged.");
  return count;
}

// Move the cursor only if it still points at this report's start. Closing the
// database without COMMIT rolls back both writes.
function record(db, { start, end, id }, count) {
  db.exec("BEGIN IMMEDIATE");
  const { changes } = db.prepare("UPDATE cursor SET last_end = ? WHERE slot = 1 AND last_end = ?").run(end, start);
  if (changes !== 1) throw new Error("Another process moved the cursor. Nothing recorded. Run next again.");
  db.prepare("INSERT INTO reports (end_utc, start_utc, event_count, request_id) VALUES (?, ?, ?, ?)")
    .run(end, start, count, id);
  db.exec("COMMIT");
}

const print = (value) => console.log(JSON.stringify(value, null, 2));

async function run(db, action) {
  if (action === "last-input") {
    const row = db.prepare("SELECT * FROM reports ORDER BY end_utc DESC LIMIT 1").get();
    if (!row) throw new Error("No saved report yet.");
    const occurrence = occurrenceAfter(row.start_utc);
    if (occurrence.id !== row.request_id || occurrence.end !== row.end_utc ||
        (await getReceipt("next", occurrence)).status !== "succeeded") {
      throw new Error("Could not confirm those exact bytes against the original worker.");
    }
    return process.stdout.write(occurrence.input);
  }

  const start = db.prepare("SELECT last_end FROM cursor WHERE slot = 1").get().last_end;
  if (action === "status" || start === CUTOFF) {
    const reports = db.prepare("SELECT * FROM reports WHERE end_utc <= ? ORDER BY end_utc").all(start);
    return print({ status: start === CUTOFF ? "complete" : "open", through: start, reports });
  }

  const occurrence = occurrenceAfter(start);
  const { id, end } = occurrence;
  const receipt = await getReceipt(action, occurrence);
  const { status } = receipt;

  if (action === "next" && status === "succeeded") {
    const count = await readCount(receipt);
    record(db, occurrence, count);
    return print({ status: "recorded", start, end, count });
  }

  const work = `node first-job/worker.mjs work-next --id ${id}`;
  const then = {
    pending: `Run ${work}, then node reports.mjs next.`,
    succeeded: "Run node reports.mjs next.",
    conflict: "Stop. This ID has different input or another job definition.",
    unknown: action === "save"
      ? "The request may be saved. Run node reports.mjs next to check."
      : "Could not confirm a match. For a new request, run node reports.mjs save. " +
        "If you saved it before, check that first-job/ is the original queue first.",
  }[status];
  print({ id, status, then });
  // Only a confirmed save succeeds here. next fails until it records a report.
  if (action === "next" || !["pending", "succeeded"].includes(status)) process.exitCode = 1;
}

const [action, ...extra] = process.argv.slice(2);
if (extra.length || !["save", "next", "status", "last-input"].includes(action)) {
  console.error("Use node reports.mjs save, next, status or last-input.");
  process.exitCode = 1;
} else {
  let db;
  try {
    db = openReports(action);
    await run(db, action);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    db?.close();
  }
}
