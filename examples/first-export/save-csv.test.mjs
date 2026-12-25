// Run with: node --test save-csv.test.mjs
// Every command is a real child process in its own temporary directory.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  copyFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  readlinkSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const worker = fileURLToPath(new URL("./worker.mjs", import.meta.url));
const source = fileURLToPath(new URL("./save-csv.mjs", import.meta.url));
const database = "first-export.sqlite";
const month = "2027-02";
const smallCsv = "account,month,row,total_cents\nalice,2027-02,0,0\nalice,2027-02,1,17\n";

let root;
let dir;
let saver;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "save-csv-"));
  dir = join(root, "data");
  mkdirSync(dir);
  // Run a copy with no worker beside it, so the command has to stand alone.
  saver = join(root, "save-csv.mjs");
  copyFileSync(source, saver);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

async function run(script, ...args) {
  const child = spawn(process.execPath, [script, ...args], {
    cwd: dir,
    env: {},
    killSignal: "SIGKILL",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 30_000,
  });
  const output = { stdout: "", stderr: "" };
  for (const name of ["stdout", "stderr"]) {
    child[name].setEncoding("utf8").on("data", (text) => (output[name] += text));
  }
  const [code] = await once(child, "close");
  return { code, ...output };
}

const save = (...args) => run(saver, ...args);
const digest = (data) => createHash("sha256").update(data).digest("hex");

// Names and contents of everything in the working directory, database included.
function snapshot() {
  return Object.fromEntries(readdirSync(dir).sort().map((name) => {
    const path = join(dir, name);
    const link = lstatSync(path).isSymbolicLink();
    return [name, link ? `link to ${readlinkSync(path)}` : digest(readFileSync(path))];
  }));
}

function completed(id, csv = smallCsv, rows = 2) {
  return { id, month, rows, bytes: Buffer.byteLength(csv), sha256: digest(csv), csv };
}

// The worker's schema, closed again before any command runs.
function createQueue(...records) {
  const db = new DatabaseSync(join(dir, database));
  try {
    db.exec(`CREATE TABLE exports (
      id TEXT PRIMARY KEY, month TEXT NOT NULL,
      rows INTEGER, bytes INTEGER, sha256 TEXT, csv TEXT
    )`);
    const insert = db.prepare("INSERT INTO exports (id, month, rows, bytes, sha256, csv) VALUES (?, ?, ?, ?, ?, ?)");
    for (const { id, month, rows, bytes, sha256, csv } of records) insert.run(id, month, rows, bytes, sha256, csv);
  } finally {
    db.close();
  }
}

function assertPrivate(stderr) {
  assert.ok(!stderr.includes(basename(root)), "printed a private path");
  assert.ok(!stderr.includes("alice"), "printed row data");
  assert.doesNotMatch(stderr, /\n\s+at /, "printed a stack trace");
}

function assertFailure(result, code, message = /\S/) {
  assert.equal(result.code, code, result.stderr);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, message);
  assertPrivate(result.stderr);
}

// The new file must be the only change in the directory.
function assertSaved(result, expected, before) {
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { ...expected, status: "saved" });
  assertPrivate(result.stderr);
  assert.deepEqual(snapshot(), { ...before, [expected.file]: expected.sha256 });
  const stat = lstatSync(join(dir, expected.file));
  assert.ok(stat.isFile());
  assert.equal(stat.size, expected.bytes);
  assert.equal(stat.mode & 0o077, 0, "other users can open the CSV");
}

test("a finished worker result is saved once, and only when it is ready", async () => {
  const request = await run(worker, "request", "november", "2026-11");
  assert.equal(request.code, 0, request.stderr);
  const waiting = snapshot();
  assertFailure(await save("november", "2026-11", "november.csv"), 1, /pending/);
  assert.deepEqual(snapshot(), waiting);

  const work = await run(worker, "work", "november");
  assert.equal(work.code, 0, work.stderr);
  const ready = snapshot();
  const expected = {
    id: "november",
    month: "2026-11",
    rows: 100_000,
    bytes: 2_377_880,
    sha256: "0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e",
    file: "november.csv",
  };
  assertSaved(await save("november", "2026-11", "november.csv"), expected, ready);

  // If this reply is lost too, the name stays taken and a new one works.
  const saved = snapshot();
  assertFailure(await save("november", "2026-11", "november.csv"), 1);
  assert.deepEqual(snapshot(), saved);
  assertSaved(await save("november", "2026-11", "again.csv"), { ...expected, file: "again.csv" }, saved);
});

test("a changed calculation keeps its exact bytes and stored record count", async () => {
  const cases = [
    ["small", smallCsv, 2, "small.csv"],
    ["header-only", "account,total\n", 0, "0.csv"],
    // One record with a line break, multibyte text and no final newline.
    ["Q4_report.v2-final", 'account,note\r\nalice,"café\nsecond line"', 1, "9_Report.v2-final.csv"],
    ["n".repeat(64), smallCsv, 2, `${"n".repeat(124)}.csv`],
  ];
  createQueue(...cases.map(([id, csv, rows]) => completed(id, csv, rows)));
  for (const [id, csv, rows, file] of cases) {
    const before = snapshot();
    const { csv: _, ...receipt } = completed(id, csv, rows);
    assertSaved(await save(id, month, file), { ...receipt, file }, before);
    assert.deepEqual(readFileSync(join(dir, file)), Buffer.from(csv));
  }
});

test("a missing or unreadable queue fails without creating files", async () => {
  assertFailure(await save("small", month, "small.csv"), 1);
  assert.deepEqual(snapshot(), {});

  writeFileSync(join(dir, database), "alice is not a database\n");
  const before = snapshot();
  assertFailure(await save("small", month, "small.csv"), 1);
  assert.deepEqual(snapshot(), before);
});

test("an unknown ID or the wrong month saves nothing", async () => {
  createQueue(completed("small"));
  const before = snapshot();
  assertFailure(await save("other", month, "small.csv"), 1);
  assertFailure(await save("small", "2027-03", "small.csv"), 1, /month/);
  assert.deepEqual(snapshot(), before);
});

test("an existing filename is never replaced", async () => {
  createQueue(completed("small"));
  writeFileSync(join(dir, "empty.csv"), "");
  writeFileSync(join(dir, "identical.csv"), smallCsv);
  writeFileSync(join(dir, "different.csv"), "keep me\n");
  symlinkSync("missing-target.csv", join(dir, "link.csv"));
  const before = snapshot();
  for (const file of ["empty.csv", "identical.csv", "different.csv", "link.csv"]) {
    assertFailure(await save("small", month, file), 1);
    assert.deepEqual(snapshot(), before, file);
  }
});

test("simultaneous saves to one filename deliver one complete result", async () => {
  const records = [completed("first"), completed("second", "account,total\nalice,42\n", 1)];
  createQueue(...records);
  const before = snapshot();
  const ids = ["first", "second", "first", "second", "first", "second"];
  const results = await Promise.all(ids.map((id) => save(id, month, "shared.csv")));

  const winners = results.filter(({ code }) => code === 0);
  assert.equal(winners.length, 1);
  for (const result of results) if (result !== winners[0]) assertFailure(result, 1);
  // The file must belong to whichever command reported success.
  const { csv, ...receipt } = records.find(({ id }) => id === JSON.parse(winners[0].stdout).id);
  assertSaved(winners[0], { ...receipt, file: "shared.csv" }, before);
  assert.equal(readFileSync(join(dir, "shared.csv"), "utf8"), csv);
});

test("an inconsistent or incomplete receipt saves nothing", async () => {
  const good = completed("good");
  const changed = smallCsv.replace(",17\n", ",18\n");
  assert.equal(Buffer.byteLength(changed), good.bytes);
  const broken = {
    "same-length-change": { csv: changed },
    "empty": { csv: "", bytes: 0, sha256: digest("") },
    "non-text": { csv: Buffer.of(0xff), bytes: 1, sha256: digest(Buffer.of(0xff)) },
    "wrong-bytes": { bytes: good.bytes + 1 },
    "negative-rows": { rows: -1 },
    "fractional-rows": { rows: 1.5 },
    "no-rows": { rows: null },
    "no-bytes": { bytes: null },
    "no-sha256": { sha256: null },
    "no-csv": { csv: null },
  };
  createQueue(...Object.entries(broken).map(([id, fields]) => ({ ...good, ...fields, id })));
  const before = snapshot();
  for (const id of Object.keys(broken)) {
    assertFailure(await save(id, month, "result.csv"), 1);
    assert.deepEqual(snapshot(), before, id);
  }
});

test("help works in an empty directory", async () => {
  const help = await save("--help");
  assert.equal(help.code, 0, help.stderr);
  assert.match(help.stdout, /save-csv\.mjs/);
  assert.deepEqual(snapshot(), {});
});

test("invalid arguments exit 2 without writing or repeating them", async () => {
  createQueue(completed("small"));
  const before = snapshot();
  const outside = readdirSync(root).sort();
  const invalid = [
    [],
    ["--help", "extra"],
    ["small", month],
    ["small", month, "small.csv", "extra"],
    ...["", "../small", "-small", "small\n", "n".repeat(65)].map((id) => [id, month, "small.csv"]),
    ...["2027-13", "2027-2", "2027-02\n"].map((value) => ["small", value, "small.csv"]),
    ...[
      "", ".csv", ".small.csv", "-small.csv", "_small.csv", "small", "small.txt", "small.CSV",
      "small.csv\n", "two words.csv", "café.csv", "back\\slash.csv", "./small.csv", "../small.csv",
      "missing/small.csv", join(dir, "small.csv"), `${"n".repeat(125)}.csv`,
    ].map((file) => ["small", month, file]),
    ["small", month, "alice/private.csv"],
  ];
  for (const args of invalid) {
    assertFailure(await save(...args), 2);
    assert.deepEqual(snapshot(), before, JSON.stringify(args));
  }
  assert.deepEqual(readdirSync(root).sort(), outside);
});
