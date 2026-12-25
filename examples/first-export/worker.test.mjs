// Run with: node --test worker.test.mjs
// Every command is a real child process in its own temporary directory.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { buildCsv, buildExport } from "./worker.mjs";

const worker = fileURLToPath(new URL("./worker.mjs", import.meta.url));
const database = "first-export.sqlite";
const pending = { id: "november", month: "2026-11", status: "pending" };
const succeeded = {
  id: "november",
  month: "2026-11",
  status: "succeeded",
  rows: 100_000,
  bytes: 2_377_880,
  sha256: "0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e",
};

let dir;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "first-export-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function start(...args) {
  return spawn(process.execPath, [worker, ...args], {
    cwd: dir,
    env: {},
    killSignal: "SIGKILL",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 30_000,
  });
}

async function finish(child) {
  const output = { stdout: "", stderr: "" };
  for (const name of ["stdout", "stderr"]) {
    child[name].setEncoding("utf8").on("data", (text) => (output[name] += text));
  }
  const [code] = await once(child, "close");
  return { code, ...output };
}

const run = (...args) => finish(start(...args));

function assertReply(result, expected) {
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), expected);
}

function assertFailure(result, code, message) {
  assert.equal(result.code, code, result.stderr);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, message);
  assert.doesNotMatch(result.stderr, /\n\s+at /, "printed a stack trace");
}

function countExports() {
  const db = new DatabaseSync(join(dir, database), { readOnly: true });
  try {
    return db.prepare("SELECT count(*) AS total FROM exports").get().total;
  } finally {
    db.close();
  }
}

test("the calculation counts data records without the header", () => {
  const header = "account,month,row,total_cents\n";
  const csv = header + "alice,2026-11,0,0\nalice,2026-11,1,17\n";
  assert.deepEqual(buildExport("2026-11", 0), { csv: header, rows: 0 });
  assert.deepEqual(buildExport("2026-11", 2), { csv, rows: 2 });
  assert.equal(buildCsv("2026-11", 2), csv);
});

test("two requests with one ID save one export and changed input is rejected", async () => {
  const replies = await Promise.all([
    run("request", "november", "2026-11"),
    run("request", "november", "2026-11"),
  ]);
  for (const reply of replies) assertReply(reply, pending);
  assertFailure(await run("request", "november", "2026-12"), 1, /already saved for 2026-11/);
  assertReply(await run("status", "november"), pending);
  assert.equal(countExports(), 1);
  if (process.platform !== "win32") {
    assert.equal(statSync(join(dir, database)).mode & 0o077, 0, "other users can open the database");
  }
});

test("work saves the CSV and a replay returns the same result", async () => {
  assertReply(await run("request", "november", "2026-11"), pending);
  assertReply(await run("status", "november"), pending);
  assertFailure(await run("csv", "november"), 1, /november is pending/);

  assertReply(await run("work", "november"), succeeded);
  assertReply(await run("status", "november"), succeeded);

  const { code, stdout: csv, stderr } = await run("csv", "november");
  assert.equal(code, 0, stderr);
  const lines = csv.split("\n");
  assert.equal(lines.length, 100_002); // Header, rows and the final newline.
  assert.equal(lines[0], "account,month,row,total_cents");
  assert.equal(lines[1], "alice,2026-11,0,0");
  assert.equal(lines[100_000], "alice,2026-11,99999,98");
  assert.equal(Buffer.byteLength(csv), succeeded.bytes);
  assert.equal(createHash("sha256").update(csv).digest("hex"), succeeded.sha256);

  assertReply(await run("work", "november"), succeeded);
  assertReply(await run("request", "november", "2026-11"), succeeded);
  assertReply(await run("status", "november"), succeeded);
  assert.equal(countExports(), 1);
});

test("two concurrent workers agree on one saved result", async () => {
  assertReply(await run("request", "november", "2026-11"), pending);
  // Hold the write lock so neither worker can commit while the other starts.
  const lock = new DatabaseSync(join(dir, database));
  let replies;
  try {
    lock.exec("BEGIN IMMEDIATE");
    const workers = [start("work", "november"), start("work", "november")];
    replies = workers.map(finish);
    await sleep(1_000);
    for (const child of workers) assert.equal(child.exitCode, null, "a worker finished without the lock");
    // This transaction only holds the lock. Committing can need an exclusive
    // lock while a worker is still reading the request.
    lock.exec("ROLLBACK");
  } finally {
    lock.close();
  }
  for (const reply of await Promise.all(replies)) assertReply(reply, succeeded);
  assertReply(await run("status", "november"), succeeded);
  assert.equal(countExports(), 1);
});

test("a result survives when the worker's reply is lost", async () => {
  assertReply(await run("request", "november", "2026-11"), pending);
  const child = start("work", "november");
  child.stdout.destroy(); // Nobody is listening when the worker replies.
  assertFailure(await finish(child), 1, /output was not delivered/);
  assertReply(await run("status", "november"), succeeded);
  assertReply(await run("work", "november"), succeeded);
  assert.equal(countExports(), 1);
});

test("work-next finishes one saved request per run, in insertion order", async () => {
  // Reverse alphabetical, so sorting by ID would pick the wrong one.
  const ids = ["zulu", "mike", "alpha"];
  // Each creator has exited before the next command starts.
  for (const id of ids) assertReply(await run("request", id, "2026-11"), { ...pending, id });

  for (const [index, id] of ids.entries()) {
    assertReply(await run("work-next"), { ...succeeded, id });
    for (const later of ids.slice(index + 1)) {
      assertReply(await run("status", later), { ...pending, id: later });
    }
  }
  assert.deepEqual(await run("work-next"), { code: 0, stdout: '{"status":"idle"}\n', stderr: "" });
  assert.equal(countExports(), ids.length);
});

test("work-next skips an older export that is already finished", async () => {
  for (const id of ["zulu", "alpha"]) {
    assertReply(await run("request", id, "2026-11"), { ...pending, id });
  }
  assertReply(await run("work", "zulu"), { ...succeeded, id: "zulu" });
  assertReply(await run("work-next"), { ...succeeded, id: "alpha" });
});

test("bad arguments and unknown exports fail without creating files", async () => {
  const help = await run("--help");
  assert.equal(help.code, 0, help.stderr);
  assert.match(help.stdout, /^Usage:/);

  const invalid = [
    [],
    ["--help", "extra"],
    ["remove", "november"],
    ["request", "november"],
    ["request", "november", "2026-13"],
    ["request", "november", "2026-11", "extra"],
    ["request", "../november", "2026-11"],
    ["work", "--force"],
    ["work-next", "november"],
    ["work-next", "--force"],
    ["status", "november", "extra"],
    ["csv", "n".repeat(65)],
  ];
  for (const args of invalid) assertFailure(await run(...args), 2, /Unexpected arguments/);
  for (const command of ["work", "status", "csv"]) {
    assertFailure(await run(command, "november"), 1, /No first-export\.sqlite/);
  }
  assertFailure(await run("work-next"), 1, /No first-export\.sqlite/);
  assert.deepEqual(readdirSync(dir), []);

  assertReply(await run("request", "november", "2026-11"), pending);
  assertFailure(await run("status", "december"), 1, /No export has the ID december/);
});
