// Score the same four nine-plan bursts in each BullMQ configuration.
// No worker, database, hosted account or third-party package is required.
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";

const modes = ["thread", "priority", "reserved", "dedicated"];
const fixture = new URL(
  "./measurements/notice-latency.ndjson",
  import.meta.url,
);
const maxBytes = 64 * 1024;
const usage = "Usage: node deadlines.mjs NOTICE_MS BATCH_MS [--stdin]";
const validMs = (value) => Number.isSafeInteger(value) && value >= 0;

export function compare(text, noticeMs, batchMs) {
  if (![noticeMs, batchMs].every(validMs)) throw Error(usage);
  const runs = new Map(modes.map((name) => [name, new Map()]));
  const invalid =
    "Expected one complete --compare-queues capture with 32 matching trials.";
  if (Buffer.byteLength(text) > maxBytes) throw Error(invalid);
  const lines = text.trim().split(/\r?\n/);
  if (lines.length !== 32) throw Error(invalid);
  for (const line of lines) {
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      throw Error(invalid);
    }
    const {
      mode,
      repeat,
      count,
      match,
      notices,
      over100ms,
      slowestNoticeMs,
      totalMs,
    } = row ?? {};
    const trials = runs.get(mode);
    const anyLate = slowestNoticeMs > 100;
    if (
      !trials ||
      trials.has(repeat) ||
      !Number.isInteger(repeat) ||
      repeat < 1 ||
      repeat > 8 ||
      count !== (repeat < 4 ? 1 : repeat === 4 ? 3 : 9) ||
      match !== true ||
      ![notices, over100ms, slowestNoticeMs, totalMs].every(validMs) ||
      notices === 0 ||
      over100ms > notices ||
      anyLate !== Boolean(over100ms)
    ) {
      throw Error(invalid);
    }
    trials.set(repeat, row);
  }
  const bursts = [5, 6, 7, 8];
  const results = modes.map((mode) => {
    const lateNotice = [],
      lateBatch = [];
    let metBoth = 0;
    for (const repeat of bursts) {
      const { slowestNoticeMs, totalMs } = runs.get(mode).get(repeat);
      if (slowestNoticeMs > noticeMs) lateNotice.push(repeat);
      if (totalMs > batchMs) lateBatch.push(repeat);
      if (slowestNoticeMs <= noticeMs && totalMs <= batchMs) metBoth++;
    }
    return { mode, metBoth, lateNotice, lateBatch };
  });
  return { noticeMs, batchMs, plansPerBurst: 9, repeats: bursts, results };
}

async function capture() {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > maxBytes)
      throw Error("Expected at most 64 KiB of trial summaries.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

if (import.meta.main) {
  try {
    const { positionals, values } = parseArgs({
      options: { stdin: { type: "boolean" } },
      allowPositionals: true,
    });
    if (positionals.length !== 2 || !positionals.every((s) => /^\d+$/.test(s)))
      throw Error(usage);
    const data = values.stdin
      ? await capture()
      : await readFile(fixture, "utf8");
    const report = compare(data, ...positionals.map(Number));
    console.log(
      JSON.stringify(
        { source: values.stdin ? "stdin" : "recorded", ...report },
        null,
        2,
      ),
    );
  } catch (error) {
    console.error(error.code ? usage : error.message);
    process.exitCode = 1;
  }
}
