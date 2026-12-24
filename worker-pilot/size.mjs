import { parseTrace, replay } from "./replay.mjs";
import { demoTrace } from "./scenarios.mjs";

const MAX_BYTES = 256 * 1024;
const MAX_DEADLINE_MS = 86_400_000;
const MAX_SLOTS = 64;
const USAGE = "Usage: --size <deadline-ms> <max-slots> [--demo]";

function parseInteger(value, max, message) {
  const number = typeof value === "string" && /^[1-9][0-9]*$/.test(value) ? Number(value) : NaN;
  if (!(number <= max)) throw new Error(message);
  return number;
}

function parseArgs(args) {
  if (!Array.isArray(args) || args.length < 2 || args.length > 3) throw new Error(USAGE);
  if (args.length === 3 && args[2] !== "--demo") throw new Error(USAGE);
  return {
    deadlineMs: parseInteger(args[0], MAX_DEADLINE_MS, "Deadline must be an integer from 1 to 86400000 ms."),
    maxSlots: parseInteger(args[1], MAX_SLOTS, "Max slots must be an integer from 1 to 64."),
    demo: args.length === 3,
  };
}

async function readTrace(input) {
  if (input.isTTY) throw new Error("Pipe or redirect a trace to stdin, or use --demo.");

  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of input) {
      // Decoded strings may already have lost invalid bytes.
      if (!(chunk instanceof Uint8Array)) throw new TypeError("Expected bytes");
      size += chunk.byteLength;
      // Leaving the loop destroys the stream, so a live pipe is not drained.
      if (size > MAX_BYTES) break;
      chunks.push(chunk);
    }
  } catch {
    // Drop the original error: it may contain paths or input data.
    throw new Error("Could not read trace bytes from stdin.");
  }
  if (size > MAX_BYTES) throw new Error("Trace input exceeds 256 KiB.");

  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks));
  } catch {
    throw new Error("Trace input must be valid UTF-8.");
  }
  // With ignoreBOM, the decoder keeps a leading BOM so it can be rejected here.
  if (text.startsWith("\uFEFF")) throw new Error("Trace input must not start with a BOM.");
  return text;
}

export async function runSizing(args, input = process.stdin) {
  const { deadlineMs, maxSlots, demo } = parseArgs(args);
  const rows = parseTrace(demo ? demoTrace : await readTrace(input));

  const comparisons = Array.from({ length: maxSlots }, (_, index) => {
    const { schedule, count, ...summary } = replay(rows, { slots: index + 1, deadlineMs });
    return summary;
  });

  return {
    count: rows.length,
    deadlineMs,
    maxSlots,
    lateEvenWithoutWaiting: rows.filter(([, runMs]) => runMs > deadlineMs).length,
    firstOnTimeSlots: comparisons.find(({ late }) => late === 0)?.slots ?? null,
    comparisons,
  };
}
