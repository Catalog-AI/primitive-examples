// Standalone module for the Jobs file picker. It accepts only the two
// aligned sku,price_cents tables exported by Primitive's local price audit.
// Do not put original catalog files, secrets or personal data in the input.
const currencies = ["USD", "EUR", "GBP", "CAD", "AUD", "NZD"];
const skuPattern = /^[\p{L}\p{N}_][\p{L}\p{N}\p{M} ._:/-]*$/u;

function rows(table) {
  const lines = table.split("\n");
  if (
    lines.shift() !== "sku,price_cents" ||
    lines.pop() !== "" ||
    !lines.length
  )
    throw Error("Use Save job input to prepare both tables with product rows.");
  return lines;
}

function pair(row) {
  const [sku, cents, extra] = row.split(",");
  if (
    extra !== undefined ||
    sku.length > 128 ||
    sku.trim() !== sku ||
    !skuPattern.test(sku) ||
    !skuPattern.test(sku.normalize("NFKC")) ||
    !/^(?:0|[1-9][0-9]{0,11})$/.test(cents)
  )
    throw Error("Use the prepared rows with only a valid SKU and whole cents.");
  return [sku, cents];
}

export function preparedReport(input) {
  if (
    !input ||
    Array.isArray(input) ||
    typeof input !== "object" ||
    Object.keys(input).length !== 3 ||
    !Object.hasOwn(input, "catalog") ||
    !Object.hasOwn(input, "feed") ||
    !Object.hasOwn(input, "currency") ||
    typeof input.catalog !== "string" ||
    typeof input.feed !== "string" ||
    !currencies.includes(input.currency)
  )
    throw Error("Use a prepared catalog, feed and supported currency.");
  if (new TextEncoder().encode(JSON.stringify(input)).byteLength > 262144)
    throw Error("Keep comparisons over 256 KiB in the local price audit.");

  const catalog = rows(input.catalog);
  const feed = rows(input.feed);
  const seen = new Set();
  const output = ["sku,expected_cents,actual_cents"];
  if (catalog.length !== feed.length)
    throw Error("The two tables must have the same number of products.");
  for (let i = 0; i < catalog.length; i++) {
    const [sku, expected] = pair(catalog[i]);
    const [other, actual] = pair(feed[i]);
    if (sku !== other || seen.has(sku))
      throw Error("Keep each SKU once, in the same order in both tables.");
    seen.add(sku);
    if (expected !== actual) output.push([sku, expected, actual].join(","));
  }
  return {
    currency: input.currency,
    compared: catalog.length,
    changed: output.length - 1,
    csv: output.join("\n") + "\n",
  };
}

export default {
  name: "prepared-prices",
  timeoutSeconds: 30,
  maxAttempts: 2,
  input: { parse: preparedReport },
  async run({ currency, compared, changed, csv }, ctx) {
    ctx.signal.throwIfAborted();
    await ctx.progress(80, "Compared base prices");
    const file = await ctx.artifacts.put("feed-audit.csv", csv, "text/csv");
    const receipt = await ctx.artifacts.commit(file.id);
    return {
      currency,
      compared,
      changed,
      artifactId: file.id,
      receipt: receipt.id,
    };
  },
};
