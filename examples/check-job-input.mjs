// Node 24.24+, no packages or credentials. Check the original bytes before
// any code has turned a repeated name or a rounded number into a JS value.
import { isUtf8 } from "node:buffer";
import { writeFileSync } from "node:fs";

// The generator copies this module beside both the server client and worker.
// Check before taking input. Existing generated directories keep their original files.
export function workerRuntimeError(version = process.versions.node) {
  if (/^\d+\.\d+\.\d+$/.test(version)) {
    const [major, minor, patch] = version.split(".").map(Number);
    if (major === 24 && minor >= 24) return;
    if (major === 26 && (minor > 15 || (minor === 15 && patch >= 1))) return;
  }
  return "Use Node 24.24+ on 24.x or 26.15.1+ on 26.x. Update both the app and worker.";
}

const limit = 256 * 1024;

function fail(code, message, source, offset) {
  const error = { code, message };
  if (offset !== undefined) {
    const lines = source.slice(0, offset).split(/\r\n?|\n/);
    error.line = lines.length;
    error.column = [...lines.at(-1)].length + 1;
  }
  return { ok: false, error };
}

// Compare decimal values, allowing 1.20 and 12e-1. Expanding an exponent
// to a string of zeros could consume far more memory than the input.
function decimal(token) {
  const [mantissa, exponent = "0"] = token.split(/[eE]/);
  const [whole, fraction = ""] = mantissa.replace(/^-/, "").split(".");
  const digits = (whole + fraction).replace(/^0+/, "");
  if (!digits) return "0";
  let end = digits.length;
  while (digits[end - 1] === "0") end--;
  return (
    digits.slice(0, end) +
    "e" +
    (Number(exponent) + digits.length - end - fraction.length)
  );
}

function tooLarge() {
  return fail(
    "file_size",
    "The CLI reads up to 262144 bytes. Remove extra whitespace or split the input.",
  );
}

// Never include the parsed value in the OpenCode or CLI summary.
export function checkJobInput(bytes) {
  return inspect(bytes, false);
}

// For trusted application code only. Return the same value that passed the checks.
export function parseJobInput(bytes) {
  const result = inspect(bytes, true);
  if (!result.ok) throw new Error(result.error.message, { cause: result.error });
  return result.input;
}

// Staged jobs require an object. Apply the recorded mapping only after checking
// the original bytes. An existing object with its own items field stays intact.
export function toStagedInput(value, inputEnvelope) {
  if (Array.isArray(value)) {
    if (inputEnvelope === "items") return { items: value };
  } else if (value && typeof value === "object" && inputEnvelope === undefined) {
    return value;
  }
  throw new Error("The input does not match the staged job.");
}

function inspect(bytes, includeInput, safeIntegers = false) {
  if (!Buffer.isBuffer(bytes))
    throw new TypeError("Pass the original input as a Buffer.");
  if (bytes.length > limit) return tooLarge();
  if (!isUtf8(bytes))
    return fail("encoding", "Save the original file as UTF-8.");
  const source = bytes.toString("utf8");
  let value;
  try {
    value = JSON.parse(source);
  } catch {
    // JSON.parse may include part of the input in its error message.
    return fail(
      "syntax",
      "Use one JSON value without a byte order mark or trailing commas.",
    );
  }

  // Syntax is valid. Scan whole strings so punctuation in text is ignored.
  // Each object owns its own set of decoded names, even inside arrays.
  const tokens =
    /"(?:[^"\\]|\\.)*"(\s*:)?|-?[\d.eE+-]+|true|false|null|[{}\[\]]/g;
  const stack = [];
  for (const { 0: token, 1: colon, index } of source.matchAll(tokens)) {
    if (token === "}" || token === "]") {
      stack.pop();
      continue;
    }
    // The service starts counting at the request containing the input.
    if (stack.length + 1 >= 40)
      return fail(
        "depth",
        "Reduce nesting. The input and its enclosing request both count toward the depth limit.",
        source,
        index,
      );
    if (token === "{" || token === "[") {
      stack.push(token === "{" ? new Set() : null);
    } else if (token[0] === '"') {
      const text = JSON.parse(colon ? token.slice(0, -colon.length) : token);
      if (!text.isWellFormed() || text.includes("\0"))
        return fail(
          "unicode",
          "Remove unpaired surrogates and null characters.",
          source,
          index,
        );
      if (colon) {
        const names = stack.at(-1);
        if (names.has(text))
          return fail(
            "duplicate",
            "Give each field a unique name in this object.",
            source,
            index,
          );
        names.add(text);
      }
    } else if (/^-?\d/.test(token)) {
      const number = Number(token);
      if (!Number.isFinite(number))
        return fail(
          "overflow",
          "This number would become null. Check its range.",
          source,
          index,
        );
      const sent = String(number);
      if (
        token !== sent &&
        (Object.is(number, -0) || decimal(token) !== decimal(sent))
      )
        return fail(
          "number",
          "This number would change. Check the source and quote exact IDs if the schema accepts text.",
          source,
          index,
        );
      if (safeIntegers && Number.isInteger(number) && !Number.isSafeInteger(number))
        return fail(
          "unsafe_integer",
          "This integer is outside JavaScript's safe range. Quote exact IDs if the schema accepts text.",
          source,
          index,
        );
    }
  }
  const serializedBytes = Buffer.byteLength(JSON.stringify(value));
  if (serializedBytes > limit)
    return fail(
      "serialized_size",
      "The serialized input exceeds 262144 bytes. Split the input.",
    );
  if (includeInput) return { ok: true, input: value };
  return {
    ok: true,
    fileBytes: bytes.length,
    serializedBytes,
    remainingBytes: limit - serializedBytes,
  };
}

async function readStdin() {
  // Bound the read even for an open stream, and wait for slow producers.
  const bytes = Buffer.alloc(limit);
  let size = 0;
  for await (const chunk of process.stdin) {
    if (size + chunk.length > limit) return null;
    size += chunk.copy(bytes, size);
  }
  return bytes.subarray(0, size);
}

// Conservative sample check for the first-worker CLI. Never save the input.
export async function checkStdinSample() {
  if (process.stdin.isTTY)
    return fail("usage", "Pipe one synthetic JSON value to --check-input.");
  const input = await readStdin();
  return input ? inspect(input, false, true) : tooLarge();
}

async function main() {
  const [option, output, ...extra] = process.argv.slice(2);
  if (
    process.stdin.isTTY ||
    (option !== undefined &&
      (option !== "--save" || !output || output === "-" || extra.length))
  ) {
    return fail(
      "usage",
      "Run node examples/check-job-input.mjs [--save NEW_FILE] < input.json",
    );
  }
  const input = await readStdin();
  if (!input) return tooLarge();
  const result = checkJobInput(input);
  if (!result.ok || !output) return result;
  try {
    // Never replace a previous copy or follow a link at the destination.
    writeFileSync(output, input, { flag: "wx", mode: 0o600 });
  } catch {
    return fail(
      "save",
      "Could not save a new file. Discard any partial output. Use a fresh name in a private directory.",
    );
  }
  return { ...result, saved: true };
}

// Keep top-level await out of the module graph. CommonJS apps can require the
// generated route, which imports the runtime check through its server client.
async function printResult() {
  const result = await main().catch(() =>
    fail("read", "Could not read the input. Check the file and try again."),
  );
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}

if (import.meta.main) void printResult();
