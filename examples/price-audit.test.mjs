import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  existsSync,
  statSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { largeCatalog } from "./price-fixtures.mjs";
import {
  AuditError,
  comparePrices,
  jobInputBytes,
  maxFileBytes,
  maxRows,
  measureInput,
  preparePriceJob,
  pricesCsv,
  reviewCsv,
} from "../jobs/lib/price-audit.ts";

test("the standalone Nuxt starter carries the shared price comparison unchanged", () => {
  const source = readFileSync(new URL("../jobs/lib/price-audit.ts", import.meta.url));
  assert.deepEqual(readFileSync(new URL("../nuxt/jobs/lib/price-audit.ts", import.meta.url)), source);
});

const offers = "sku,price\n001,2.00 USD\nBlue Shirt,2.01\n";
const run = (catalog, feed = offers, currency = "USD") =>
  comparePrices({ catalog, feed, currency });
const cli = (...args) =>
  spawnSync(process.execPath, ["examples/price-audit.mjs", ...args], {
    encoding: "utf8",
    timeout: 10000,
  });
const dir = (t) => {
  const d = mkdtempSync(join(tmpdir(), "price-audit-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
};

test("two 50,000-row snapshots reproduce an independently generated report", () => {
  const { catalog, feed } = largeCatalog();
  const { changes, summary, review } = run(catalog, feed);
  assert.equal(summary.unchanged, 47500);
  assert.equal(changes.length, 2500);
  assert.equal(review.length, 0);
  const csv = pricesCsv(changes);
  assert.equal(Buffer.byteLength(csv), 52557);
  assert.equal(
    createHash("sha256").update(csv).digest("hex"),
    "75c2dc1628adcfd302a9b08c7a01ff6951a9c35ba5ac4631e25650a4f597ee4f",
  );
  assert.deepEqual(measureInput({ catalog, feed, currency: "USD" }), {
    bytes: 6388986,
    limit: 262144,
    fits: false,
  });
  const prepared = preparePriceJob({ catalog, feed, currency: "USD" });
  assert.equal(prepared.job.bytes, 1700100);
  assert.equal(prepared.inputJson, null);
});

test("preview a large batch without saving parts or disclosing rows", (t) => {
  const { catalog, feed } = largeCatalog(),
    d = dir(t);
  const a = join(d, "catalog.jsonl"),
    b = join(d, "offers.csv"),
    out = join(d, "new");
  writeFileSync(a, catalog);
  writeFileSync(b, feed);
  const args = [
    "--catalog",
    a,
    "--feed",
    b,
    "--currency",
    "USD",
    "--plan-batch",
  ];
  const check = cli(...args, "--strict");
  assert.equal(check.status, 1);
  assert.equal(check.stderr, "");
  const r = JSON.parse(check.stdout);
  assert.equal(r.batch.runs, 7);
  assert.equal(r.batch.largestInputBytes, 262118);
  assert.equal(r.reportSha256, r.batch.reportSha256);
  assert.doesNotMatch(check.stdout, /SKU-|gid:|shopify/);
  assert.equal(cli(...args, "--out", out, "--write-job-input").status, 2);
  assert.equal(existsSync(out), false);
  writeFileSync(b, feed + "SKU-000001,199,USD\n");
  const fail = cli(...args, "--out", out);
  assert.equal(fail.status, 2);
  assert.equal(JSON.parse(fail.stderr).code, "review");
  assert.equal(existsSync(out), false);
});

test("quoted commas, multiline titles, escaped quotes, BOM, CRLF and tabs", () => {
  const catalog =
    '\ufeffTitle,"Variant SKU","Variant Price",Variant Compare At Price\r\n"New, ""blue""\r\nedition","Blue Shirt",2.00,4.00\r\n"Kids","001","2",2.90';
  const { summary, changes } = run(catalog, offers.replaceAll(",", "\t"));
  assert.equal(summary.compared, 2);
  assert.equal(summary.review, 0);
  assert.equal(summary.unchanged, 1);
  assert.deepEqual(changes, [
    { sku: "Blue Shirt", expected: 200, actual: 201 },
  ]);
  assert.equal(
    pricesCsv(changes),
    "sku,expected_cents,actual_cents\nBlue Shirt,200,201\n",
  );
  assert.equal(run(offers).summary.status, "equal");
});

test("compare exactly, in feed order, preserving case, Unicode and leading zeros", () => {
  const res = run(
    "SKU,Price\nA,1.2\n001,0.01\n1,1\né,2.99\na,0\n",
    "sku,price_cents\n1,99\nA,122\n001,1\na,100\né,299",
  );
  assert.deepEqual(
    res.changes.map((c) => [c.sku, c.expected, c.actual]),
    [
      ["1", 100, 99],
      ["A", 120, 122],
      ["a", 0, 100],
    ],
  );
  assert.equal(res.summary.unchanged, 2);
  assert.equal(res.summary.review, 0);
});

test("duplicate, missing, extra, uncertain price and sale rows cannot count as matches", () => {
  const a =
    "sku,price\nA,9\nB,7\nA,10\nC,1\nD,2\nE,3\nF,4\nG,5\nH,6\nI,10\nJ,11\n";
  const b =
    "sku,price,currency,sale_price\nB,7,USD,\nB,5,USD,\nA,3,USD,\nD,1,CAD,\nE,2.985,USD,\nF,4,USD,3\nG,4,USD,\nH,6,USD,\nI,10 EUR,USD,\nJ,11,,\nK,0,USD,";
  const res = run(a, b);
  assert.equal(res.summary.compared, 2);
  assert.equal(res.summary.changed, 1);
  assert.equal(res.summary.unchanged, 1);
  assert.equal(res.summary.status, "needs_review");
  assert.equal(res.summary.review, 9);
  assert.deepEqual(res.summary.reasons, {
    duplicate: 2,
    invalid_sku: 0,
    only_catalog: 1,
    only_feed: 1,
    currency: 3,
    price: 1,
    sale_price: 1,
  });
  assert.equal(reviewCsv(res.review).split("\n")[1], "duplicate,B,3,2,1,2");
  assert.ok(reviewCsv(res.review).includes("duplicate,A,2,4,2,1\n"));
  assert.ok(reviewCsv(res.review).includes("only_catalog,C,5,,1,0\n"));
  assert.ok(reviewCsv(res.review).includes("only_feed,K,,12,0,1\n"));
});

test("uncertain or non-decimal prices are never rounded into agreement", () => {
  for (const price of [
    "",
    "012.345",
    "1e2",
    "-0.25",
    "+2",
    "$9.99",
    "1.2.3",
    "1 000",
    "2,01",
    "Infinity",
    "12345678901.00",
  ]) {
    const s = run('sku,price\nA,"' + price + '"', "sku,price\nA,1");
    assert.equal(s.summary.reasons.price, 1, price);
    assert.equal(s.summary.compared, 0);
  }
  const equ = run(
    "SKU,price\nA,9999999999.99 GBP",
    "sku,price_cents,currency\nA,999999999999,GBP",
    "GBP",
  );
  assert.equal(equ.summary.status, "equal");
  assert.throws(() => run(offers, offers, "JPY"), { code: "currency" });
});

test("invalid keys are identified only by record, excluded from CSV output and never coerced", () => {
  const tricky = [
    "=123",
    "+100",
    "-100",
    "＠x",
    "＝1",
    "-X",
    " _x",
    "A ",
    "a;b",
    "=1+2",
    "A\\u0009B".replace("\\u0009", "\t"),
    "",
    "🛒",
    "K".repeat(129),
  ];
  const { review, changes } = run(
    "sku,price\n" + tricky.map((k) => k + ",10").join("\n"),
    "sku,price\nZ,1",
  );
  assert.equal(changes.length, 0);
  assert.equal(
    review.filter((x) => x.reason === "invalid_sku").length,
    tricky.length,
  );
  assert.equal(review[0].catalog, 2);
  assert.ok(!reviewCsv(review).includes("123"));
  assert.throws(
    () => pricesCsv([{ sku: "=x", expected: 2, actual: 3 }]),
    AuditError,
  );
  assert.throws(
    () => reviewCsv([{ sku: "+1", reason: "duplicate" }]),
    AuditError,
  );
});

test("structural errors fail with the source and record, without echoing cells", () => {
  for (const file of [
    "sku,price\nbad,2,3",
    "sku,price\nbad",
    'sku,price\n"bad,2',
    'sku,price\n"bad"x,2',
    'sku,price\nb"ad,2',
    "sku,sku,price\nA,B,2",
    "SKU,Variant SKU,price\nA,B,2",
    "sku,PRICE,price_cents\nA,2,200",
    "sku,price\rA,1",
    "id,price\nx,2",
    "sku,price\n" + '"A"'.repeat(95000) + ",1",
    "sku,price\nA,1\n\nB,2",
    '{"sku":"bad","sku":"A","price_cents":1}',
    '{"sku":"bad","s\\u006bu":"A","price_cents":1}',
    '{"sku":"bad","price_cents":2,"x":{}}',
    '{"sku":"bad","price_cents":false,"currency":[]}',
    "{bad",
    '{"sku":"bad"}',
  ]) {
    assert.throws(
      () => run(file),
      (e) =>
        e instanceof AuditError &&
        e.side === "catalog" &&
        e.record > 0 &&
        !e.message.includes("bad"),
    );
  }
  assert.throws(() => run("sku,price\n"), { code: "empty" });
  assert.throws(() => run("sku,price\nA,\0"), { code: "encoding" });
  assert.throws(() => run("sku,price\nA,\ud800"), { code: "encoding" });
});

test("JSONL distinguishes numeric SKUs, invalid cents, and a literal escaped quote", () => {
  const data = [
    '{"sku":1,"price_cents":1}',
    '{"sku":"001","price_cents":200.000000000000001}',
    '{"id":"a\\":x","sku":"Blue Shirt","price_cents":"201"}',
  ].join("\r\n");
  const res = run(data);
  assert.equal(res.summary.reasons.price, 1);
  assert.equal(res.summary.reasons.invalid_sku, 1);
  assert.equal(res.summary.unchanged, 1);
});

test("local byte, row and hosted JSON limits are separate and inclusive", () => {
  const sample = { catalog: "sku,price\nA,1", feed: "💼\n", currency: "USD" };
  const bytes = Buffer.byteLength(JSON.stringify(sample));
  sample.feed += "x".repeat(jobInputBytes - bytes);
  assert.equal(measureInput(sample).fits, true);
  sample.feed += '"';
  assert.equal(measureInput(sample).bytes, jobInputBytes + 2);
  assert.equal(measureInput(sample).fits, false);
  assert.throws(() => run("é".repeat(maxFileBytes / 2 + 1)), { code: "size" });
  const dense = "sku,price\n" + "A,1\n".repeat(maxRows);
  assert.equal(run(dense).summary.catalogRows, maxRows);
  assert.throws(() => run(dense + "A,1"), { code: "rows" });
});

test("CLI summary is private by default, strict failures are actionable, existing outputs survive", (t) => {
  const root = dir(t),
    dest = join(root, "result");
  const check = cli("--demo", "--out", dest, "--strict");
  assert.equal(check.status, 1);
  assert.equal(check.stderr, "");
  const s = JSON.parse(check.stdout);
  assert.equal(s.changed, 1);
  assert.equal(
    s.reportSha256,
    "4c28b95ac64e8445ccaf474dd875b32baf81745268fff4d5c28c8d59906d030e",
  );
  assert.ok(!check.stdout.includes("MUG"));
  assert.ok(!check.stdout.includes(root));
  assert.ok(!existsSync(join(dest, "input.json")));
  assert.equal(statSync(dest).mode & 0o077, 0);
  const file = join(dest, "feed-audit.csv");
  assert.equal(statSync(file).mode & 0o077, 0);
  assert.equal(cli("--demo", "--out", dest).status, 2);
  assert.ok(readFileSync(file, "utf8").includes("MUG-02,1895,1995"));
  const small = join(root, "small");
  assert.equal(cli("--demo", "--out", small, "--write-job-input").status, 0);
  const input = readFileSync(join(small, "input.json"), "utf8");
  assert.equal(Buffer.byteLength(input), s.job.bytes);
  assert.equal(
    pricesCsv(comparePrices(JSON.parse(input)).changes),
    readFileSync(file, "utf8"),
  );
});

test("job input keeps both sides of every match and no incidental source columns", (t) => {
  const root = dir(t);
  const dest = join(root, "prepared");
  const catalog =
    "Variant SKU,Variant Price,Title,Private note\r\n" +
    '001,0.10,"New, blue","private memo\n' +
    "x".repeat(180000) +
    '"\r\n' +
    "東京é,1.05,formula,=HYPERLINK(1)\r\n";
  const feed =
    "sku\tprice\tlink\n東京é\t1.05 EUR\t" +
    "y".repeat(100000) +
    "\n001\t0.09 EUR\thttps://example.invalid\n";
  const a = join(root, "catalog.csv"),
    b = join(root, "feed.tsv");
  writeFileSync(a, catalog);
  writeFileSync(b, feed);
  const result = cli(
    "--catalog",
    a,
    "--feed",
    b,
    "--currency",
    "EUR",
    "--out",
    dest,
    "--write-job-input",
  );
  assert.equal(result.status, 0);
  const summary = JSON.parse(result.stdout);
  assert.equal(summary.compared, 2);
  assert(summary.job.sourceBytes > jobInputBytes);
  const path = join(dest, "input.json");
  const body = readFileSync(path, "utf8");
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.equal(summary.job.bytes, Buffer.byteLength(body));
  assert.doesNotMatch(
    result.stdout,
    /private|"001"|東京|HYPERLINK|link|example\.invalid/,
  );
  const input = JSON.parse(body);
  assert.deepEqual(input, {
    catalog: "sku,price_cents\n東京é,105\n001,10\n",
    feed: "sku,price_cents\n東京é,105\n001,9\n",
    currency: "EUR",
  });
  assert.deepEqual(comparePrices(input), run(catalog, feed, "EUR"));
  assert.equal(
    pricesCsv(comparePrices(input).changes),
    readFileSync(join(dest, "feed-audit.csv"), "utf8"),
  );
});

test("projected UTF-8 JSON fits at the limit, never truncates a larger input", () => {
  const rows = Array.from(
    { length: 9359 },
    (_, i) => String(i).padStart(7, "0") + (i === 0 ? "東京é" : "") + ",1000\n",
  ).join("");
  const catalog = "sku,price_cents\n" + rows;
  for (const [extra, amount] of [
    [0, "10000"],
    [1, "100000"],
  ]) {
    const feed = catalog.replace("é,1000\n", "é," + amount + "\n");
    const data = { catalog, feed, currency: "USD" };
    assert.equal(measureInput(data).bytes, jobInputBytes + extra);
    const result = preparePriceJob(data);
    assert.equal(result.summary.compared, 9359);
    assert.equal(result.job.bytes, jobInputBytes + extra);
    assert.equal(result.job.fits, extra === 0);
    assert.equal(result.inputJson, extra === 0 ? JSON.stringify(data) : null);
  }
});

test("never prepare an apparently complete job from the matched subset", () => {
  for (const tail of [
    "B,4,",
    "A,2,",
    "=cmd,3,",
    "Z,1.011,",
    "Z,1 USD,2",
    "Z,2 CAD,",
  ]) {
    const data = {
      catalog: "sku,price\nA,1\nZ,2\n",
      feed: "sku,price,sale_price\nA,1,\n" + tail + "\n",
      currency: "USD",
    };
    const result = preparePriceJob(data);
    assert(result.summary.review > 0);
    assert.equal(result.inputJson, null);
    assert.equal(result.job.bytes, null);
    assert.equal(result.job.fits, false);
  }
});

test("partial comparisons are labeled. Invalid files and unsafe job requests fail before writes", (t) => {
  const root = dir(t),
    a = join(root, "private-a"),
    b = join(root, "private-b"),
    dest = join(root, "out");
  writeFileSync(a, offers);
  writeFileSync(b, "sku,price\nsecret,1\n");
  const args = ["--catalog", a, "--feed", b, "--currency", "USD"];
  const res = cli(...args, "--strict");
  assert.equal(res.status, 3);
  assert.equal(JSON.parse(res.stdout).review, 3);
  assert.ok(!res.stdout.includes("secret"));
  assert.equal(cli(...args, "--out", dest, "--write-job-input").status, 2);
  assert.ok(!existsSync(dest));
  writeFileSync(b, offers);
  assert.equal(cli(...args, "--strict").status, 0);
  writeFileSync(b, Buffer.from([0xff, 0x00]));
  const invalid = cli(...args, "--out", dest);
  assert.equal(JSON.parse(invalid.stderr).code, "encoding");
  assert.ok(!invalid.stderr.includes(root));
  assert.ok(!existsSync(dest));
  const link = join(root, "link");
  symlinkSync(a, link);
  assert.equal(
    cli("--catalog", link, "--feed", a, "--currency", "USD").status,
    2,
  );
  for (const invalidArgs of [
    ["--demo", "--demo"],
    ["--demo", "--feed", a],
    ["--demo", "--upload"],
    [],
    ["--demo", "--write-job-input"],
  ])
    assert.equal(cli(...invalidArgs).status, 2);
});
