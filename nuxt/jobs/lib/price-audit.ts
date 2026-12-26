// Shared by a browser worker, the local Node command and the bounded job.
// No network, disk access, clocks, locale conversions or spreadsheet evaluation.
export const maxFileBytes = 16 * 1024 * 1024;
export const maxRows = 100_000;
export const jobInputBytes = 262144;
export const currencies = ["USD", "EUR", "GBP", "CAD", "AUD", "NZD"] as const;
export type Currency = (typeof currencies)[number];
export type Snapshot = { catalog: string; feed: string; currency: Currency };
type Side = "catalog" | "feed";
export class AuditError extends Error {
  readonly code: string;
  readonly side?: Side;
  readonly record?: number;
  constructor(code: string, message: string, side?: Side, record?: number) {
    super(message);
    this.name = "AuditError";
    this.code = code;
    this.side = side;
    this.record = record;
  }
}

function invalid(side: Side, record: number, message: string): never {
  throw new AuditError("invalid_record", message, side, record);
}

// RFC 4180 style quotes, escaped quotes, embedded line breaks and UTF-8.
// Also accept LF and tabs. Fail closed on ragged records or stray quotes.
function separator(text: string) {
  let inside = false;
  for (const c of text) {
    if (c === '"') inside = !inside;
    if (!inside && c === "\t") return c;
    if (!inside && (c === "," || c === "\n" || c === "\r")) break;
  }
  return ",";
}
function* delimited(text: string, side: Side) {
  const sep = separator(text);
  let cells: string[] = [],
    start = 0,
    quoted = false,
    closed = false,
    record = 1;
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i];
    if (i - start > 262144)
      invalid(side, record, "A cell exceeds 262,144 characters.");
    if (quoted) {
      if (ch === undefined)
        invalid(
          side,
          record,
          "Close the quoted field before the end of the file.",
        );
      if (ch === '"') {
        if (text[i + 1] === '"') i++;
        else {
          quoted = false;
          closed = true;
        }
      }
      continue;
    }
    if (ch === '"' && i === start) {
      quoted = true;
      continue;
    }
    if (ch !== sep && ch !== "\r" && ch !== "\n" && ch !== undefined) {
      if (ch === '"' || closed)
        invalid(
          side,
          record,
          "Use double quotes around the entire field. Double each quote inside it.",
        );
      continue;
    }
    if (ch === "\r" && text[i + 1] !== "\n")
      invalid(side, record, "Use LF or CRLF line endings.");
    if (ch === undefined && i === start && cells.length === 0) return;
    if (cells.length >= 256) invalid(side, record, "Keep at most 256 columns.");
    cells.push(
      closed
        ? text.slice(start + 1, i - 1).replaceAll('""', '"')
        : text.slice(start, i),
    );
    closed = false;
    if (ch !== sep) {
      if (ch === "\r") i++;
      yield cells;
      cells = [];
      record++;
    }
    start = i + 1;
  }
}

type Raw = {
  sku: unknown;
  price: unknown;
  cents: boolean;
  currency?: unknown;
  sale?: string;
};
function* table(text: string, side: Side): Generator<Raw> {
  const records = delimited(text, side);
  const head = records.next().value;
  if (!head) invalid(side, 1, "Include a header and at least one row.");
  const columns = head.map((s) => s.trim().toLowerCase().replaceAll("_", " "));
  function column(names: string[], required = false) {
    const hits = columns.flatMap((key, i) => (names.includes(key) ? [i] : []));
    if (hits.length > 1 || (required && !hits.length))
      throw new AuditError(
        "columns",
        "Include exactly one " +
          names.join(" or ") +
          " column. Remove duplicate headings.",
        side,
        1,
      );
    return hits[0] ?? -1;
  }
  const key = column(["sku", "variant sku"], true);
  const amount = column(["price", "variant price", "price cents"], true);
  const currency = column(["currency", "currency code"]);
  const sale = column(["sale price"]);
  let n = 1;
  for (const row of records) {
    n++;
    if (row.length !== columns.length)
      invalid(
        side,
        n,
        "The field count differs from the header. Check the separator and quoted fields.",
      );
    yield {
      sku: row[key],
      price: row[amount],
      cents: columns[amount] === "price cents",
      currency: row[currency],
      sale: row[sale],
    };
  }
}

// Flat product JSONL only. Count separators outside strings to reject
// duplicate (including escaped) keys before accepting JSON.parse's last value.
function* jsonLines(text: string, side: Side): Generator<Raw> {
  let n = 0;
  for (let i = 0; i < text.length;) {
    let j = text.indexOf("\n", i);
    if (j < 0) j = text.length;
    n++;
    if (j - i > 16384)
      invalid(side, n, "Keep each JSONL record under 16,385 characters.");
    const line = text.slice(i, j).trim();
    i = j + 1;
    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(line);
    } catch {
      invalid(side, n, "Use one complete product object per line.");
    }
    const shape = line.replace(/"(?:[^"\\]|\\.)*"/g, '""');
    if (
      !obj ||
      typeof obj !== "object" ||
      Array.isArray(obj) ||
      /[{}\[\]]/.test(shape.slice(1, -1)) ||
      shape.split(":").length - 1 !== Object.keys(obj).length ||
      !Object.hasOwn(obj, "sku") ||
      !Object.hasOwn(obj, "price_cents") ||
      Object.keys(obj).some(
        (k) => !["id", "sku", "price_cents", "currency"].includes(k),
      )
    )
      invalid(
        side,
        n,
        "Use one flat object with sku, price_cents and optional currency and id. Do not repeat keys.",
      );
    yield {
      sku: obj.sku,
      price:
        typeof obj.price_cents === "number" && /:\s*-?\d+[eE.]/.test(shape)
          ? null
          : obj.price_cents,
      cents: true,
      currency: obj.currency,
    };
  }
}

type Uncertain = "currency" | "price" | "sale_price";
type Reason =
  Uncertain | "duplicate" | "invalid_sku" | "only_catalog" | "only_feed";
type Item = { record: number; rows: number; amount: number | Uncertain };
export type Finding = { sku: string; expected: number; actual: number };
export type Review = {
  reason: Reason;
  sku: string;
  catalog?: number;
  feed?: number;
  catalogRows?: number;
  feedRows?: number;
};

// Keep user data out of executable spreadsheet syntax. For unsupported keys
// provide a record number without ever copying the value into a CSV.
function safeSku(v: unknown): v is string {
  return (
    typeof v === "string" &&
    v.length <= 128 &&
    v.trim() === v &&
    /^[\p{L}\p{N}_][\p{L}\p{N}\p{M} ._:/-]*$/u.test(v) &&
    /^[\p{L}\p{N}_][\p{L}\p{N}\p{M} ._:/-]*$/u.test(v.normalize("NFKC"))
  );
}

function amount(row: Raw, currency: Currency): number | Uncertain {
  if (row.sale?.trim()) return "sale_price";
  if (
    row.currency !== undefined &&
    (typeof row.currency !== "string" || row.currency.trim() !== currency)
  )
    return "currency";
  const value =
    typeof row.price === "string"
      ? row.price.trim()
      : typeof row.price === "number" && Number.isSafeInteger(row.price)
        ? String(row.price)
        : "";
  if (row.cents) return /^[0-9]{1,12}$/.test(value) ? Number(value) : "price";
  const parts = /^([0-9]{1,10})(?:\.([0-9]{1,2}))?(?: +([A-Z]{3}))?$/.exec(
    value,
  );
  if (!parts) return "price";
  if (parts[3] && parts[3] !== currency) return "currency";
  return Number(parts[1]) * 100 + Number((parts[2] ?? "").padEnd(2, "0"));
}

const encoder = new TextEncoder();
const size = (s: string) => encoder.encode(s).length;
function index(text: string, side: Side, currency: Currency, review: Review[]) {
  if (
    typeof text !== "string" ||
    text.length > maxFileBytes ||
    size(text) > maxFileBytes
  )
    throw new AuditError("size", "Keep each file at or below 16 MiB.", side);
  if (!text.isWellFormed() || /[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(text))
    throw new AuditError(
      "encoding",
      "Use UTF-8 text without control characters.",
      side,
    );
  const body = text.replace(/^\uFEFF/, "");
  const json = body.trimStart().startsWith("{");
  const input = json ? jsonLines(body, side) : table(body, side);
  const items = new Map<string, Item>();
  let rows = 0;
  for (const row of input) {
    if (++rows > maxRows)
      throw new AuditError(
        "rows",
        "Keep each file at or below 100,000 data rows.",
        side,
      );
    const record = rows + (json ? 0 : 1);
    if (!safeSku(row.sku)) {
      review.push({ reason: "invalid_sku", sku: "", [side]: record });
      continue;
    }
    const prior = items.get(row.sku);
    if (prior) prior.rows++;
    else items.set(row.sku, { record, rows: 1, amount: amount(row, currency) });
  }
  if (!rows)
    throw new AuditError("empty", "Include at least one product row.", side);
  return { items, rows };
}

export function comparePrices(input: Snapshot) {
  return compare(input);
}

function compare(
  input: Snapshot,
  paired?: (sku: string, expected: number, actual: number) => void,
) {
  const { catalog, feed, currency } = input;
  if (!currencies.includes(currency))
    throw new AuditError(
      "currency",
      "Choose one supported two-decimal currency for both snapshots.",
    );
  const review: Review[] = [];
  const a = index(catalog, "catalog", currency, review);
  const b = index(feed, "feed", currency, review);
  const changes: Finding[] = [];
  let unchanged = 0;
  function match(sku: string, left?: Item, right?: Item) {
    let reason: Reason;
    if ((left?.rows ?? 0) > 1 || (right?.rows ?? 0) > 1) reason = "duplicate";
    else if (!left) reason = "only_feed";
    else if (!right) reason = "only_catalog";
    else if (typeof left.amount !== "number") reason = left.amount;
    else if (typeof right.amount !== "number") reason = right.amount;
    else {
      paired?.(sku, left.amount, right.amount);
      if (left.amount !== right.amount)
        changes.push({ sku, expected: left.amount, actual: right.amount });
      else unchanged++;
      return;
    }
    review.push({
      reason,
      sku,
      catalog: left?.record,
      feed: right?.record,
      catalogRows: left?.rows,
      feedRows: right?.rows,
    });
  }
  for (const [sku, item] of b.items) match(sku, a.items.get(sku), item);
  for (const [sku, item] of a.items) if (!b.items.has(sku)) match(sku, item);
  const reasons: Record<Reason, number> = {
    duplicate: 0,
    invalid_sku: 0,
    only_feed: 0,
    only_catalog: 0,
    price: 0,
    currency: 0,
    sale_price: 0,
  };
  for (const { reason } of review) reasons[reason]++;
  const summary = {
    currency,
    catalogRows: a.rows,
    feedRows: b.rows,
    compared: unchanged + changes.length,
    unchanged,
    changed: changes.length,
    review: review.length,
    reasons,
    status: review.length
      ? "needs_review"
      : changes.length
        ? "differences"
        : "equal",
  };
  return { summary, changes, review };
}

export function pricesCsv(changes: Finding[]) {
  let csv = "sku,expected_cents,actual_cents\n";
  for (const { sku, expected, actual } of changes) {
    if (
      !safeSku(sku) ||
      !Number.isSafeInteger(expected) ||
      !Number.isSafeInteger(actual)
    )
      throw new AuditError("csv", "Invalid change record.");
    csv += sku + "," + expected + "," + actual + "\n";
  }
  return csv;
}
export function reviewCsv(items: Review[]) {
  let csv = "reason,sku,catalog_record,feed_record,catalog_rows,feed_rows\n";
  for (const { reason, sku, catalog, feed, catalogRows, feedRows } of items) {
    const values = [
      catalog,
      feed,
      catalogRows ?? Number(catalog !== undefined),
      feedRows ?? Number(feed !== undefined),
    ];
    if (
      !/^[a-z_]+$/.test(reason) ||
      (sku !== "" && !safeSku(sku)) ||
      values.some((n) => n !== undefined && (!Number.isSafeInteger(n) || n < 0))
    )
      throw new AuditError("csv", "Invalid review record.");
    csv += [reason, sku, ...values].join(",") + "\n";
  }
  return csv;
}

export function measureInput({ catalog, feed, currency }: Snapshot) {
  const bytes = size(JSON.stringify({ catalog, feed, currency }));
  return { bytes, limit: jobInputBytes, fits: bytes <= jobInputBytes };
}

function pairedLines(sku: string, expected: number, actual: number) {
  const left = sku + "," + expected + "\n";
  const right = sku + "," + actual + "\n";
  // Includes escaped newlines and UTF-8, excluding enclosing quotes.
  const extra = size(JSON.stringify(left)) + size(JSON.stringify(right)) - 4;
  return { left, right, extra };
}

// Only exact one-to-one comparisons can be sent to the example job. Build two
// new tables from validated values. Never copy through other columns or send
// a subset of the rows when a price, currency or SKU needs investigation.
export function preparePriceJob(input: Snapshot) {
  const header = "sku,price_cents\n";
  const projected = { catalog: header, feed: header, currency: input.currency };
  let bytes = measureInput(projected).bytes;
  const result = compare(input, (sku, expected, actual) => {
    const { left, right, extra } = pairedLines(sku, expected, actual);
    bytes += extra;
    if (bytes <= jobInputBytes) {
      projected.catalog += left;
      projected.feed += right;
    }
  });
  const complete = result.summary.review === 0;
  const fits = complete && bytes <= jobInputBytes;
  const job = {
    sourceBytes: measureInput(input).bytes,
    bytes: complete ? bytes : null,
    limit: jobInputBytes,
    fits,
  };
  return {
    ...result,
    job,
    inputJson: fits ? JSON.stringify(projected) : null,
  };
}

// Validate both complete snapshots together. A duplicate in the last row can
// invalidate the first row. Expose no part until the whole comparison passes.
export function preparePriceParts(input: Snapshot) {
  const header = "sku,price_cents\n";
  const { currency } = input;
  const parts: string[] = [];
  const base = measureInput({ catalog: header, feed: header, currency }).bytes;
  let catalog = header,
    feed = header,
    bytes = base;
  function flush() {
    if (catalog === header) return;
    const json = JSON.stringify({ catalog, feed, currency });
    if (bytes !== size(json) || bytes > jobInputBytes)
      throw new AuditError("size", "Check the prepared job size.");
    parts.push(json);
    catalog = feed = header;
    bytes = base;
  }
  const { summary, changes } = compare(input, (sku, expected, actual) => {
    const { left, right, extra } = pairedLines(sku, expected, actual);
    if (bytes + extra > jobInputBytes) flush();
    catalog += left;
    feed += right;
    bytes += extra;
  });
  if (summary.review)
    throw new AuditError(
      "review",
      "Resolve all review items before preparing parts.",
    );
  flush();
  return { summary, changes, parts };
}
