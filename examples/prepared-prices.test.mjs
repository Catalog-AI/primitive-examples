import assert from "node:assert/strict";
import { hash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  currencies,
  preparePriceJob,
  pricesCsv,
} from "../jobs/lib/price-audit.ts";
import job, { preparedReport } from "../jobs/prepared-prices.mjs";

const source = {
  catalog: "sku,price,description\nA,12.99,private\nB,3,private\n",
  feed: "sku,price\nB,3\nA,14.50\n",
  currency: "USD",
};
const input = JSON.parse(preparePriceJob(source).inputJson);
const expected = "sku,expected_cents,actual_cents\nA,1299,1450\n";

test("the module has no imports and the manifest describes the same job", () => {
  const read = (ext) =>
    readFileSync(new URL("../jobs/prepared-prices." + ext, import.meta.url));
  assert.doesNotMatch(
    read("mjs").toString(),
    /\b(?:import|require|fetch|process|eval)\b/,
  );
  const spec = JSON.parse(read("json"));
  for (const key of ["name", "maxAttempts", "timeoutSeconds"])
    assert.equal(spec[key], job[key]);
  assert.equal(spec.inputSchema.additionalProperties, false);
  assert.deepEqual(spec.inputSchema.required, ["catalog", "feed", "currency"]);
  assert.deepEqual(spec.inputSchema.properties.currency.enum, currencies);
  assert.deepEqual(preparedReport(input), {
    currency: "USD",
    compared: 2,
    changed: 1,
    csv: expected,
  });
  const guide = readFileSync(
    new URL("../docs/browser-prices.md", import.meta.url),
    "utf8",
  );
  for (const ext of ["mjs", "json"]) {
    const digest = hash("sha256", read(ext));
    assert.ok(
      guide
        .split("\n")
        .some(
          (line) =>
            line.includes("prepared-prices." + ext) && line.includes(digest),
        ),
    );
    console.log(ext, "SHA-256", digest);
  }
  const sample = preparePriceJob({
    currency: "USD",
    catalog:
      "Variant SKU,Variant Price\nMUG-01,14.00\nMUG-02,18.95\nMUG-03,21.50\n",
    feed: "sku\tprice\nMUG-02\t19.95 USD\nMUG-01\t14.00 USD\nMUG-03\t21.50 USD\n",
  });
  const { csv, compared, changed } = preparedReport(
    JSON.parse(sample.inputJson),
  );
  assert.equal(compared, 3);
  assert.equal(changed, 1);
  assert.equal(Buffer.byteLength(csv), 49);
  assert.ok(guide.includes(csv));
  assert.ok(guide.includes(hash("sha256", csv)));
});

test("agrees with the independent local comparison in every supported currency", () => {
  const rows = [
    "001",
    "Étoile",
    "Blue XL",
    "Α1",
    "茶",
    "A/B",
    "A-B",
    "_1",
    "__proto__",
    "A:B",
  ];
  for (const currency of currencies) {
    const catalog =
      "sku,price_cents\n" +
      rows.map((v, i) => v + "," + (i === 0 ? "999999999999" : i)).join("\n") +
      "\n";
    const feed =
      "sku,price_cents\n" +
      rows
        .map((v, i) => v + "," + (i % 2 ? i + 1 : i))
        .reverse()
        .join("\n") +
      "\n";
    const result = preparePriceJob({ catalog, feed, currency });
    assert.equal(result.job.fits, true);
    const report = preparedReport(JSON.parse(result.inputJson));
    assert.equal(report.csv, pricesCsv(result.changes));
    assert.equal(report.changed, 6);
    assert.equal(report.compared, rows.length);
    assert.equal(report.currency, currency);
  }
  const equal = preparedReport({ ...input, feed: input.catalog });
  assert.equal(equal.changed, 0);
  assert.equal(equal.csv, "sku,expected_cents,actual_cents\n");
});

test("the module accepts the complete projection only and never echoes rejected values", () => {
  const header = "sku,price_cents\n";
  const table = "A,0\nB,1\n";
  const invalid = [
    null,
    [],
    {},
    { ...input, currency: "JPY" },
    { ...input, catalog: 7 },
    { ...input, extra: true },
    source,
    { ...input, catalog: header },
    { ...input, feed: header + "B,300\n" },
    { ...input, feed: header + table },
    { ...input, catalog: input.catalog.trimEnd() },
    { ...input, feed: input.feed.replaceAll("\n", "\r\n") },
    { ...input, feed: input.feed.replace("B,", "X,") },
  ];
  for (const row of [
    "A,1\nA,1",
    "A,001",
    "A,-1",
    "A,1.25",
    "A,+1",
    "A,1e3",
    "A,1000000000000",
    "A,\t0",
    "A,0,private",
    "private ",
    "A",
    "",
    "A,",
    ",1",
    "-A,2",
    "A ,2",
    "=private,0",
    "﹦private,0",
    "Ａ＋1,0",
    'A"B,2',
    "A\tB,1",
    "A\u0000B,1",
    "A".repeat(129) + ",0",
  ]) {
    const value = header + row + "\n";
    invalid.push({ ...input, catalog: value, feed: value });
  }
  for (const value of invalid)
    assert.throws(
      () => job.input.parse(value),
      (e) => {
        assert.doesNotMatch(e.message, /private/);
        return true;
      },
    );
});

test("rejects oversized UTF-8 data before producing a report", () => {
  const table =
    "sku,price_cents\n" +
    Array.from({ length: 8000 }, (_, i) => "茶茶茶" + i + ",1\n").join("");
  const value = { catalog: table, feed: table, currency: "USD" };
  assert.ok(JSON.stringify(value).length < 262144);
  assert.ok(Buffer.byteLength(JSON.stringify(value)) > 262144);
  assert.throws(() => preparedReport(value), /256 KiB/);
});

test("a lost commit response leads to one receipt and the new attempt's own file", async () => {
  const writes = new Set();
  let puts = 0;
  const run = async (attempt, signal = new AbortController().signal) =>
    job.run(job.input.parse(input), {
      signal,
      async progress(n) {
        assert.equal(n, 80);
      },
      artifacts: {
        async put(name, body, mime) {
          assert.equal(name, "feed-audit.csv");
          assert.equal(mime, "text/csv");
          assert.equal(body, expected);
          puts++;
          return { id: "file-" + attempt };
        },
        async commit(id) {
          assert.equal(id, "file-" + attempt);
          const key = "same-run";
          const prior = writes.has(key);
          writes.add(key);
          if (attempt === 1) throw Error("lost commit reply");
          assert.ok(prior);
          return { id: "receipt", committed: false };
        },
      },
    });
  await assert.rejects(run(1, AbortSignal.abort()), { name: "AbortError" });
  assert.equal(puts, 0);
  await assert.rejects(run(1), /lost commit/);
  assert.deepEqual(await run(2), {
    currency: "USD",
    compared: 2,
    changed: 1,
    artifactId: "file-2",
    receipt: "receipt",
  });
  assert.equal(puts, 2);
  assert.equal(writes.size, 1);
});
