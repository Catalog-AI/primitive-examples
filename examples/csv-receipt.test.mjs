import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { hash } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  checkCsv,
  CsvError,
  parseReceipt,
  receiptFromCsv,
  receiptFromRows,
  receiptLimits,
} from "./csv-receipt.mjs";

const bytes = (text) => [Buffer.from(text)];
const receipt = async (header, rows) =>
  JSON.stringify(await receiptFromRows(header, rows));
const check = async (expected, value) => checkCsv(expected, bytes(value));
const error = (code) => (err) =>
  err instanceof CsvError &&
  err.code === code &&
  !err.message.includes("private");
const heading = ["id", "total"];

test("the independent record format has a portable SHA-256 for each ordered group", async () => {
  const values = [
    ["001", "4"],
    ["x,y", 'a"b'],
    ["line\nbreak", "𝟙"],
    ["", ""],
  ];
  const data = await receiptFromRows(heading, values);
  assert.deepEqual(data, {
    format: "primitive-csv-receipt/v1",
    columns: 2,
    rows: 4,
    header: hash("sha256", '["id","total"]\n'),
    groups: [
      hash(
        "sha256",
        '["001","4"]\n["x,y","a\\"b"]\n["line\\nbreak","𝟙"]\n["",""]\n',
      ),
    ],
  });
  const raw = Buffer.from(
    '\ufeff"id",total\r\n001,4\r\n"x,y","a""b"\r\n"line\nbreak",𝟙\r\n,',
  );
  for (let i = 0; i <= raw.length; i++) {
    assert.deepEqual(
      await receiptFromCsv([raw.subarray(0, i), raw.subarray(i)]),
      data,
    );
  }
  assert.deepEqual(
    await receiptFromCsv(Array.from(raw, (b) => Buffer.of(b))),
    data,
  );
  assert.deepEqual(await receiptFromCsv([raw, Buffer.from("\n")]), data);
  assert.deepEqual(await receiptFromCsv([raw, Buffer.from("\r\n")]), data);
});

test("a shifted page can preserve both expected size and count", async () => {
  const rows = Array.from({ length: 2000 }, (_, i) => [
    String(i + 1),
    String((i + 1) * 10),
  ]);
  const expected = await receipt(heading, rows);
  const csv = (list) =>
    "id,total\n" + list.map((r) => r.join(",") + "\n").join("");
  const shifted = [...rows.slice(0, 1000), ...rows.slice(999, 1999)];
  assert.equal(Buffer.byteLength(csv(rows)), Buffer.byteLength(csv(shifted)));
  assert.equal((await check(expected, csv(rows))).matches, true);
  assert.deepEqual(await check(expected, csv(shifted)), {
    matches: false,
    headerMatches: true,
    countMatches: true,
    expectedRows: 2000,
    actualRows: 2000,
    firstDifference: { from: 769, to: 1024 },
  });
});

test("report column and row differences independently without leaking values", async () => {
  const expected = await receipt(heading, [
    ["01", "10"],
    ["01", "10"],
    ["02", "20"],
  ]);
  for (const text of [
    "01,10\n02,20\n",
    "01,10\n01,10\n02,20\n03,30\n",
    "01,10\n02,20\n01,10\n",
    "1,10\n01,10\n02,20\n",
    "01,10\n01,10\n02,20.00\n",
    "01,10\n01,10\n02,private\n",
  ]) {
    const result = await check(expected, "id,total\n" + text);
    assert.equal(result.matches, false);
    assert.equal(result.firstDifference.from, 1);
    assert.doesNotMatch(JSON.stringify(result), /private|[a-f0-9]{32}/);
  }
  const header = await check(expected, "ID,total\n01,10\n01,10\n02,20\n");
  assert.equal(header.headerMatches, false);
  assert.equal(header.matches, false);
  assert.equal(header.firstDifference, null);
  const literal = await receipt(
    ["item"],
    [['=HYPERLINK("private")'], [" a "], ["\r\n"]],
  );
  assert.doesNotMatch(literal, /HYPERLINK|private/);
  assert.equal(
    (await check(literal, 'item\n"=HYPERLINK(""private"")"\n a \n"\r\n"\n'))
      .matches,
    true,
  );
  assert.equal(
    (await check(literal, 'item\n"=HYPERLINK(""private"")"\n a \n"\n"\n'))
      .matches,
    false,
  );
  assert.equal(
    (await check(await receipt(["empty"], []), "empty")).matches,
    true,
  );
  assert.equal(
    (await check(await receipt(["empty"], [[""]]), 'empty\n""')).matches,
    true,
  );
});

test("stop on malformed CSV, unsupported cells, repeated headings and interrupted reads", async () => {
  for (const [text, code] of [
    ["", "header"],
    ["a,a", "header"],
    ["a, ", "header"],
    ["a,b\n\n", "blank"],
    ['a\nprivate"x', "csv"],
    ['a\n"x"private', "csv"],
    ['a\n"private', "csv"],
    ["a\r", "csv"],
    ["a\rb", "csv"],
    ["a\nprivate\0", "value"],
    ["a,b\nprivate\n", "width"],
    ["a,b\nx,y,z", "width"],
    ["a\n" + "x".repeat(16385), "record_size"],
    [",".repeat(256), "columns"],
  ])
    await assert.rejects(receiptFromCsv(bytes(text)), error(code));
  for (const invalid of [
    1,
    NaN,
    null,
    true,
    undefined,
    [],
    {},
    "x\0",
    "\ud808",
  ]) {
    await assert.rejects(receiptFromRows(["id"], [[invalid]]), error("value"));
  }
  await assert.rejects(receiptFromCsv(["private"]), error("stream"));
  await assert.rejects(
    receiptFromCsv([...bytes("id\n"), Buffer.of(0xe2, 0x82)]),
    error("encoding"),
  );
  await assert.rejects(receiptFromCsv([Buffer.of(0xff)]), error("encoding"));
  async function* interrupted() {
    yield Buffer.from("id\n1\n");
    throw new Error("input unavailable");
  }
  await assert.rejects(receiptFromCsv(interrupted()), /input unavailable/);
});

test("invalid or ambiguous receipts fail before consuming a CSV", async () => {
  const original = await receipt(heading, [["1", "10"]]);
  const saved = parseReceipt(original);
  assert.deepEqual(parseReceipt(original + "\r\n"), saved);
  let read = false;
  async function* never() {
    read = true;
    yield Buffer.from("private");
  }
  for (const text of [
    "private",
    "null",
    original + "{}",
    original.replace("{", '{"rows":0,'),
    original.replace("v1", "v2"),
    original.replace("rows", "items"),
    " ".repeat(receiptLimits.receiptBytes + 1),
    original.replace(saved.header, "x".repeat(64)),
    ...[
      { columns: 1.1 },
      { rows: -1 },
      { rows: 0 },
      { groups: [[]] },
      { groups: [] },
      { token: "private" },
    ].map((patch) => JSON.stringify({ ...saved, ...patch })),
  ])
    await assert.rejects(checkCsv(text, never()), error("receipt"));
  assert.equal(read, false);
});

test("file checks stay local, refuse replacements and report stable exit codes", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "csv-check-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const command = fileURLToPath(new URL("./check-csv.mjs", import.meta.url));
  function run(status, ...args) {
    const result = spawnSync(process.execPath, [command, ...args], {
      cwd: dir,
      encoding: "utf8",
      timeout: 8000,
      env: {},
    });
    assert.equal(result.status, status, result.stderr);
    assert.doesNotMatch(
      result.stdout + result.stderr,
      /private|csv-check-|\.csv\b|[a-f0-9]{64}/,
    );
    return JSON.parse(status === 2 ? result.stderr : result.stdout);
  }
  const source = join(dir, "private.csv");
  const target = join(dir, "private.json");
  writeFileSync(source, "id,value\n0001,private\n");
  assert.equal(run(0, "make", source, target).saved, true);
  const text = readFileSync(target, "utf8");
  assert.equal(parseReceipt(text).rows, 1);
  assert.doesNotMatch(text, /private|value|0001,/);
  if (process.platform !== "win32")
    assert.equal(statSync(target).mode & 0o077, 0);
  assert.equal(run(0, "check", target, source).matches, true);
  writeFileSync(source, "id,value\n0001,edited\n");
  assert.equal(run(1, "check", target, source).matches, false);
  assert.equal(run(2, "make", source, target).error, "exists");
  assert.equal(readFileSync(target, "utf8"), text);
  writeFileSync(source, "id,value\nprivate");
  assert.equal(run(2, "check", target, source).error, "width");
  assert.equal(run(2, "check", target, dir).error, "file");
  assert.equal(run(2, "check", source, target).error, "receipt");
  if (process.platform !== "win32") {
    const link = join(dir, "private-link");
    symlinkSync(source, link);
    assert.equal(run(2, "make", link, join(dir, "new.json")).error, "file");
    writeFileSync(source, "id,value\n0001,private\n");
    assert.equal(run(2, "make", source, link).error, "exists");
    assert.equal(readFileSync(source, "utf8"), "id,value\n0001,private\n");
  }
  assert.equal(run(0, "--demo").incomplete.matches, false);
});

test("group limits, multibyte records and bounded streams", async () => {
  const row = ["𝟙".repeat(receiptLimits.recordUnits / 2)];
  const expected = await receipt(["key"], Array(256).fill(row));
  async function* stream() {
    yield Buffer.from("key\r\n");
    const chunk = Buffer.from(row[0] + "\r\n");
    for (let j = 0; j < 256; j++) yield chunk;
  }
  assert.equal((await checkCsv(expected, stream())).matches, true);
  const extra = await checkCsv(
    expected,
    (async function* () {
      yield* stream();
      yield Buffer.from("1");
    })(),
  );
  assert.deepEqual(extra.firstDifference, { from: 257, to: 257 });
  const max = await receiptFromRows(["key"], []);
  max.rows = receiptLimits.rows;
  max.groups = Array(Math.ceil(max.rows / receiptLimits.groupRows)).fill(
    max.header,
  );
  assert.equal(parseReceipt(JSON.stringify(max) + "\n").rows, max.rows);
  // The bound must hold for arbitrary byte streams including custom readers.
  const large = new Uint8Array(receiptLimits.bytes + 1);
  await assert.rejects(receiptFromCsv([large]), error("size"));
});

test("the published source receipt snippet blocks a wrong total", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "csv-doc-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const text = readFileSync(
    new URL("../docs/csv-completeness.md", import.meta.url),
    "utf8",
  );
  const [snippet] = [...text.matchAll(/\x60{3}js\n([\s\S]+?)\n\x60{3}/g)].map(
    (m) => m[1],
  );
  assert.ok(snippet.includes("receiptFromRows"));
  const command = snippet.replace(
    "./examples/csv-receipt.mjs",
    new URL("./csv-receipt.mjs", import.meta.url).href,
  );
  for (const [total, code] of [
    ["20.00", 0],
    ["20.01", 1],
  ]) {
    writeFileSync(
      join(dir, "download.csv"),
      "id,total\n001,10.00\n002," + total + "\n",
    );
    const result = spawnSync(process.execPath, ["--input-type=module"], {
      cwd: dir,
      input: command,
      env: {},
      encoding: "utf8",
      timeout: 8000,
    });
    assert.equal(result.status, code, result.stderr);
    if (code) assert.match(result.stderr, /Error: Hold the report for review/);
  }
});
