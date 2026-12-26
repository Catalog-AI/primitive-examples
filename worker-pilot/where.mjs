import { parseJobInput } from "../examples/check-job-input.mjs";
import { choose } from "../examples/worker-planner/placement.mjs";

const MAX_BYTES = 4 * 1024;

// Keep the example in sync with the report preset in where/viewer.mjs.
const DEMO = {
  existingQueueMeetsDeadline: false,
  mayRunInRequest: false,
  mayRunInBrowser: false,
  sharedPrivateDisk: true,
  calculation: "standalone_typescript",
  jobSize: "small",
  data: "non_sensitive",
};

function isDemo(args) {
  if (Array.isArray(args)) {
    if (args.length === 0) return false;
    if (args.length === 1 && args[0] === "--demo") return true;
  }
  throw new Error("Pipe one JSON object with no other options, or use only --demo.");
}

async function readFacts(input) {
  if (input.isTTY) throw new Error("Pipe or redirect one JSON object to stdin, or use --demo.");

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
    throw new Error("Could not read JSON bytes from stdin. Check the source and try again.");
  }
  if (size > MAX_BYTES) throw new Error("Input exceeds 4 KiB. Provide only the placement facts.");

  try {
    return parseJobInput(Buffer.concat(chunks));
  } catch (error) {
    // Parser messages are fixed text. Keep the message and drop the cause.
    throw new Error(error.message);
  }
}

export async function runPlacement(args, input = process.stdin) {
  return choose(isDemo(args) ? DEMO : await readFacts(input));
}
