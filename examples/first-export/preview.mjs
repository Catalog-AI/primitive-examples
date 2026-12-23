// Node 24.20+. Times the real buildExport from worker.mjs on this thread, then on
// a worker thread. Keep both files together. Synthetic data, nothing is saved.
import { createHash } from "node:crypto";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { buildExport } from "./worker.mjs";

export const maxRows = 1_000_000;
const defaultRows = 100_000;
const month = "2026-01";
const threadTask = "first-export-preview";
const note = "Both runs live in this process. If it dies, a thread cannot recover work you accepted.";

const usage = `Usage: node preview.mjs [ROWS]

ROWS is 1 to ${maxRows} and defaults to ${defaultRows}. Prints JSON, times in milliseconds:
  calculationMs  buildExport alone, timed on the thread that ran it
  timerWaitMs    how long a 1 ms timer, set just before the work, took to fire
  startupMs      creating the thread and loading its code, until it says ready
  roundTripMs    sending the request until the whole CSV is back on this thread

Run this several times on the hardware you plan to use. Startup and load vary.
${note}
`;

const since = (start) => Number((performance.now() - start).toFixed(3));

function checkRows(rows) {
  if (!Number.isInteger(rows) || rows < 1 || rows > maxRows) {
    throw RangeError(`rows must be a whole number from 1 to ${maxRows}.`);
  }
}

function startTimer() {
  const scheduled = performance.now();
  return new Promise((resolve) => setTimeout(() => resolve(since(scheduled)), 1));
}

// Hashing happens after the measurements, so it is not part of any of them.
function describe({ csv, rows }) {
  return { rows, bytes: Buffer.byteLength(csv), sha256: createHash("sha256").update(csv).digest("hex") };
}

function nextMessage(worker) {
  return new Promise((resolve, reject) => {
    worker.once("message", resolve);
    worker.once("messageerror", reject);
    worker.once("error", reject);
    worker.once("exit", (code) => reject(Error(`The thread exited with code ${code} before replying.`)));
  });
}

async function measureDirect(month, rows) {
  const timer = startTimer();
  const started = performance.now();
  const result = buildExport(month, rows); // The timer cannot fire until this returns.
  const calculationMs = since(started);
  return { calculationMs, timerWaitMs: await timer, ...describe(result) };
}

export async function measureThread(month, rows) {
  checkRows(rows);
  const created = performance.now();
  const worker = new Worker(new URL(import.meta.url), { workerData: threadTask });
  try {
    await nextMessage(worker);
    const startupMs = since(created);
    const timer = startTimer();
    const sent = performance.now();
    worker.postMessage({ month, rows });
    // The CSV is copied back. Receiving it still takes time on this thread, which
    // roundTripMs includes but the timer can miss because it may already have fired.
    const { calculationMs, ...result } = await nextMessage(worker);
    const roundTripMs = since(sent);
    return { startupMs, calculationMs, roundTripMs, timerWaitMs: await timer, ...describe(result) };
  } finally {
    await worker.terminate();
  }
}

export async function previewExport(rows = defaultRows) {
  checkRows(rows);
  const direct = await measureDirect(month, rows);
  const thread = await measureThread(month, rows);
  if (direct.sha256 !== thread.sha256) throw Error("The two runs produced different CSV files.");
  return { node: process.version, month, direct, thread };
}

if (!isMainThread && workerData === threadTask) {
  parentPort.once("message", ({ month, rows }) => {
    const started = performance.now();
    const result = buildExport(month, rows);
    parentPort.postMessage({ calculationMs: since(started), ...result });
  });
  parentPort.postMessage("ready");
} else if (isMainThread && import.meta.main) {
  const args = process.argv.slice(2);
  const [input = String(defaultRows)] = args;
  if (args.length === 1 && input === "--help") {
    process.stdout.write(usage);
  } else if (args.length > 1 || !/^[1-9]\d*$/.test(input) || Number(input) > maxRows) {
    console.error(`Unexpected arguments.\n\n${usage}`);
    process.exitCode = 2;
  } else {
    try {
      console.log(JSON.stringify({ ...(await previewExport(Number(input))), note }, null, 2));
    } catch (error) {
      console.error(`Failed: ${error.message}`);
      process.exitCode = 1;
    }
  }
}
