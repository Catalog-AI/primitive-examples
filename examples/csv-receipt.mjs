// No dependencies, network, storage or source identifiers. Use the same
// checks in a server and a browser. Keep the receipt private and trusted.
export const receiptLimits = Object.freeze({
  bytes: 128 * 1024 * 1024,
  rows: 1_000_000,
  columns: 256,
  recordUnits: 16_384,
  receiptBytes: 256 * 1024,
  groupRows: 256,
});
const format = "primitive-csv-receipt/v1";
const encoder = new TextEncoder();
const hex = /^[0-9a-f]{64}$/;

export class CsvError extends Error {
  constructor(code, message, record) {
    super(message);
    this.name = "CsvError";
    this.code = code;
    if (record) this.record = record;
  }
}

function invalid(record) {
  throw new CsvError(
    "csv",
    "Check UTF-8, quotes and record separators.",
    record,
  );
}

async function sha256(text) {
  if (!globalThis.crypto?.subtle)
    throw new CsvError(
      "crypto",
      "SHA-256 requires a secure browser context or Node 24.",
    );
  const data = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return Array.from(new Uint8Array(data), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

// Consume UTF-8 incrementally. A CRLF or doubled quote can cross a chunk
// boundary. Within quotes, preserve every character, including CR and LF.
async function* parseCsv(chunks) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0,
    record = 1,
    row = [],
    field = "",
    units = 0;
  let quoted = false,
    endedQuote = false,
    cr = false,
    started = false;
  function append(c) {
    if (++units > receiptLimits.recordUnits)
      throw new CsvError(
        "record_size",
        "A record exceeds the text limit.",
        record,
      );
    field += c;
  }
  function finishField() {
    if (row.length >= receiptLimits.columns)
      throw new CsvError("columns", "Too many columns.", record);
    row.push(field);
    field = "";
    endedQuote = false;
  }
  function finishRow() {
    if (!started)
      throw new CsvError(
        "blank",
        "Remove blank records. Quote an empty single field.",
        record,
      );
    finishField();
    const result = row;
    row = [];
    units = 0;
    started = false;
    record++;
    return result;
  }
  function* consume(bytes, stream) {
    let text;
    try {
      text = decoder.decode(bytes, { stream });
    } catch {
      throw new CsvError("encoding", "Use valid UTF-8 text.");
    }
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (cr) {
        if (c !== "\n") invalid(record);
        cr = false;
        yield finishRow();
      } else if (quoted) {
        if (c === '"') {
          quoted = false;
          endedQuote = true;
        } else append(c);
      } else if (c === "\r") {
        cr = true;
      } else if (c === "\n") {
        yield finishRow();
      } else {
        started = true;
        if (c === ",") finishField();
        else if (c === '"') {
          if (endedQuote) append(c);
          else if (field) invalid(record);
          quoted = true;
          endedQuote = false;
        } else {
          if (endedQuote) invalid(record);
          append(c);
        }
      }
    }
  }
  for await (const bytes of chunks) {
    if (!(bytes instanceof Uint8Array))
      throw new CsvError("stream", "Supply a stream of byte chunks.");
    size += bytes.length;
    if (size > receiptLimits.bytes)
      throw new CsvError("size", "Each CSV must be at most 128 MiB.");
    for (let i = 0; i < bytes.length; i += 65536)
      yield* consume(bytes.subarray(i, i + 65536), true);
  }
  yield* consume(undefined, false);
  if (cr || quoted) invalid(record);
  if (started) yield finishRow();
}

function frame(row, columns, record) {
  if (
    !Array.isArray(row) ||
    !row.length ||
    row.length > receiptLimits.columns ||
    (columns !== undefined && row.length !== columns)
  )
    throw new CsvError(
      "width",
      "Check the number of fields in this record.",
      record,
    );
  let units = 0;
  for (const cell of row) {
    if (typeof cell !== "string" || cell.includes("\0") || !cell.isWellFormed())
      throw new CsvError(
        "value",
        "Use Unicode text without NUL in every cell.",
        record,
      );
    units += cell.length;
    if (units > receiptLimits.recordUnits)
      throw new CsvError(
        "record_size",
        "A record exceeds the text limit.",
        record,
      );
  }
  // Encode each field explicitly. Prevent CSV delimiters, escaped newlines
  // or alternative quoting from changing logical record boundaries.
  return JSON.stringify(row) + "\n";
}

async function build(records) {
  let columns,
    header,
    rows = 0;
  const groups = [];
  const batch = [];
  async function flush() {
    groups.push(await sha256(batch.join("")));
    batch.length = 0;
  }
  for await (const row of records) {
    if (header === undefined) {
      const encoded = frame(row, undefined, 1);
      if (row.some((cell) => !cell.trim()) || new Set(row).size !== row.length)
        throw new CsvError("header", "Use unique, nonempty column names.", 1);
      columns = row.length;
      header = await sha256(encoded);
      continue;
    }
    if (++rows > receiptLimits.rows)
      throw new CsvError("rows", "Use at most 1,000,000 data records.");
    batch.push(frame(row, columns, rows + 1));
    if (batch.length === receiptLimits.groupRows) await flush();
  }
  if (header === undefined)
    throw new CsvError("header", "Include a header row.");
  if (batch.length) await flush();
  return { format, columns, header, rows, groups };
}

// Read ordered, already formatted strings from the approved source. Generate
// this independently of the pagination and serialization path under test.
export function receiptFromRows(columns, rows) {
  async function* records() {
    yield columns;
    yield* rows;
  }
  return build(records());
}

export function receiptFromCsv(chunks) {
  return build(parseCsv(chunks));
}

export function parseReceipt(text) {
  function bad() {
    throw new CsvError(
      "receipt",
      "Use the original compact v1 receipt without edits.",
    );
  }
  if (
    typeof text !== "string" ||
    text.length > receiptLimits.receiptBytes ||
    encoder.encode(text).length > receiptLimits.receiptBytes
  )
    bad();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    bad();
  }
  if (!parsed || parsed.format !== format) bad();
  const { columns, header, rows, groups } = parsed;
  if (
    !Number.isSafeInteger(columns) ||
    columns < 1 ||
    columns > receiptLimits.columns ||
    typeof header !== "string" ||
    !hex.test(header) ||
    !Number.isSafeInteger(rows) ||
    rows < 0 ||
    rows > receiptLimits.rows ||
    !Array.isArray(groups) ||
    groups.length !== Math.ceil(rows / receiptLimits.groupRows) ||
    !groups.every((x) => typeof x === "string" && hex.test(x))
  )
    bad();
  const value = { format, columns, header, rows, groups };
  // Requiring the writer's exact layout also rejects repeated and unknown keys.
  if (JSON.stringify(value) !== text.replace(/\r?\n$/, "")) bad();
  return value;
}

export async function checkCsv(receiptText, chunks) {
  const expected = parseReceipt(receiptText);
  const actual = await receiptFromCsv(chunks);
  const headerMatches =
    actual.header === expected.header && actual.columns === expected.columns;
  const countMatches = actual.rows === expected.rows;
  const size = receiptLimits.groupRows;
  const length = Math.max(expected.groups.length, actual.groups.length);
  let firstDifference = null;
  for (let i = 0; i < length; i++) {
    if (actual.groups[i] === expected.groups[i]) continue;
    firstDifference = {
      from: i * size + 1,
      to: Math.min((i + 1) * size, Math.max(expected.rows, actual.rows)),
    };
    break;
  }
  return {
    matches: headerMatches && countMatches && firstDifference === null,
    headerMatches,
    countMatches,
    expectedRows: expected.rows,
    actualRows: actual.rows,
    firstDifference,
  };
}
