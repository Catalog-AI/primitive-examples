// Score the recorded BullMQ bursts or matched pairs from your own worker.
// No worker, database, hosted account or third-party package is required.
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";

const modes = ["thread", "priority", "reserved", "dedicated"];
const fixture = new URL(
  "./measurements/notice-latency.ndjson",
  import.meta.url,
);
const maxBytes = 64 * 1024;
const usage =
  "Usage: node deadlines.mjs NOTICE_MS BATCH_MS [--stdin | --pairs COUNT]";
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
  return score(runs, [5, 6, 7, 8], 9, noticeMs, batchMs);
}

function score(runs, bursts, plansPerBurst, noticeMs, batchMs) {
  const results = Array.from(runs, ([mode, trials]) => {
    const lateNotice = [],
      lateBatch = [];
    let metBoth = 0;
    for (const repeat of bursts) {
      const { slowestNoticeMs, totalMs } = trials.get(repeat);
      if (slowestNoticeMs > noticeMs) lateNotice.push(repeat);
      if (totalMs > batchMs) lateBatch.push(repeat);
      if (slowestNoticeMs <= noticeMs && totalMs <= batchMs) metBoth++;
    }
    return { mode, metBoth, lateNotice, lateBatch };
  });
  return { noticeMs, batchMs, plansPerBurst, repeats: bursts, results };
}

function comparePairs(text, count, noticeMs, batchMs) {
  const [header, ...rows] = text.replace(/\r?\n$/, "").split(/\r?\n/);
  const invalid = "Expected complete, verified pairs in the RESULTS.md format.";
  if (
    header !==
      "repeat,plans,currentNotices,currentNoticeMs,currentBatchMs,candidateNotices,candidateNoticeMs,candidateBatchMs,verified" ||
    rows.length !== count
  )
    throw Error(invalid);

  const current = new Map();
  const candidate = new Map();
  const unequalNoticeCounts = [];
  let plansPerBurst;
  for (const [i, row] of rows.entries()) {
    const fields = row.split(",");
    if (
      fields.pop() !== "true" ||
      fields.length !== 8 ||
      !fields.every((v) => /^(0|[1-9]\d*)$/.test(v) && validMs(Number(v)))
    )
      throw Error(invalid);
    const [repeat, plans, countA, aNotice, aBatch, countB, bNotice, bBatch] =
      fields.map(Number);
    plansPerBurst ??= plans;
    if (
      repeat !== i + 1 ||
      !countA ||
      !countB ||
      !plans ||
      plans !== plansPerBurst
    )
      throw Error(invalid);
    if (countA !== countB) unequalNoticeCounts.push(repeat);
    current.set(repeat, { slowestNoticeMs: aNotice, totalMs: aBatch });
    candidate.set(repeat, { slowestNoticeMs: bNotice, totalMs: bBatch });
  }
  const repeats = [...current.keys()];
  const runs = new Map([
    ["current", current],
    ["candidate", candidate],
  ]);
  const report = score(runs, repeats, plansPerBurst, noticeMs, batchMs);
  const [currentMiss, candidateMiss] = report.results.map(
    (r) => new Set([...r.lateNotice, ...r.lateBatch]),
  );
  return {
    ...report,
    unequalNoticeCounts,
    currentOnly: repeats.filter(
      (n) => !currentMiss.has(n) && candidateMiss.has(n),
    ),
    candidateOnly: repeats.filter(
      (n) => currentMiss.has(n) && !candidateMiss.has(n),
    ),
  };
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
      options: {
        stdin: { type: "boolean" },
        pairs: { type: "string", multiple: true },
      },
      allowPositionals: true,
    });
    if (positionals.length !== 2 || !positionals.every((s) => /^\d+$/.test(s)))
      throw Error(usage);
    const limits = positionals.map(Number);
    const pairs = values.pairs;
    const count = Number(pairs?.[0]);
    if (
      !limits.every(validMs) ||
      (pairs &&
        (values.stdin ||
          pairs.length !== 1 ||
          !/^[1-9]\d*$/.test(pairs[0]) ||
          !validMs(count) ||
          count < 3))
    )
      throw Error(usage);
    const source = pairs ? "pairs" : values.stdin ? "stdin" : "recorded";
    const data =
      source === "recorded" ? await readFile(fixture, "utf8") : await capture();
    const report = pairs
      ? comparePairs(data, count, ...limits)
      : compare(data, ...limits);
    console.log(JSON.stringify({ source, ...report }, null, 2));
  } catch (error) {
    console.error(error.code ? usage : error.message);
    process.exitCode = 1;
  }
}
