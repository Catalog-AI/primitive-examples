// Exercise both generated workers from separate processes on private queues.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

const cli = join(import.meta.dirname, "first-worker.mjs");
const node = (cwd, args, input) =>
  spawnSync(process.execPath, args, { cwd, input, env: {}, encoding: "utf8", timeout: 30_000 });

function output(child) {
  assert.equal(child.status, 0, child.stderr);
  return child.stdout;
}

function refused(child, code = 1) {
  assert.equal(child.status, code, child.stderr);
  assert.equal(child.stdout, "");
}

function generate(t, csv) {
  const app = mkdtempSync(join(tmpdir(), "summary-"));
  t.after(() => rmSync(app, { recursive: true, force: true }));
  if (!csv) writeFileSync(join(app, "job.mjs"), `
    import { existsSync, writeFileSync } from "node:fs";
    import { setTimeout as sleep } from "node:timers/promises";
    writeFileSync(new URL("./loaded", import.meta.url), "");
    export async function echo(input) {
      while (!existsSync(new URL("./release", import.meta.url))) await sleep(20);
      return input;
    }
  `);
  output(node(app, [cli, "--init", ...(csv ? [] : ["--from", "./job.mjs#echo"])]));
  const dir = join(app, csv ? "first-export" : "first-job");
  const file = join(dir, csv ? "first-export.sqlite" : "requests.sqlite");
  const worker = join(dir, "worker.mjs");
  const run = (...args) => node(dir, [worker, ...args]);
  const save = id => output(node(dir, [worker, "request", id, ...(csv ? ["2026-11"] : [])], '{"n":1}'));
  return { app, dir, file, worker, run, save };
}

for (const csv of [false, true]) {
  const name = csv ? "CSV" : "function";
  test(`${name} summary counts beyond one page without exposing IDs or loading the job`, (t) => {
    const { app, dir, file, worker, run, save } = generate(t, csv);
    const files = readdirSync(dir).sort();
    refused(run("summary"));
    refused(run("summary", "extra"), csv ? 2 : 1);
    assert.deepEqual(readdirSync(dir).sort(), files);

    for (let n = 1; n <= 22; n++) save("job-" + n);
    const before = readFileSync(file);
    assert.equal(output(run("summary")), '{"pending":22,"completed":0}\n');
    assert.deepEqual(readFileSync(file), before);
    // A reader sees only committed rows even while another connection is writing.
    const writer = new DatabaseSync(file);
    try {
      writer.exec("BEGIN IMMEDIATE; DELETE FROM " + (csv ? "exports" : "requests"));
      assert.equal(output(run("summary")), '{"pending":22,"completed":0}\n');
    } finally {
      writer.close(); // Roll back the test deletion.
    }
    assert.equal(existsSync(join(app, "loaded")), false);

    writeFileSync(join(app, "release"), "");
    output(csv ? run("work", "job-1") : run("work-next", "--id", "job-1"));
    save("job-1");
    save("job-2");
    const expected = '{"pending":21,"completed":1}\n';
    assert.equal(output(run("summary")), expected);
    const elsewhere = node(app, [worker, "summary"]);
    if (csv) refused(elsewhere);
    else assert.equal(output(elsewhere), expected);
    assert.equal(existsSync(join(app, "first-export.sqlite")), false);
  });

  test(`${name} summary refuses an incomplete or unrelated queue`, (t) => {
    const { file, run } = generate(t, csv);
    const db = new DatabaseSync(file);
    db.exec(csv ? "CREATE TABLE exports (id TEXT PRIMARY KEY, sha256 TEXT)" :
      "CREATE TABLE requests (id TEXT PRIMARY KEY, result TEXT)");
    db.close();
    const before = readFileSync(file);
    refused(run("summary"));
    assert.deepEqual(readFileSync(file), before);
    writeFileSync(file, "not a database");
    refused(run("summary"));
  });
}

test("the request stays pending until the worker saves its result", async (t) => {
  const { app, worker, run, save } = generate(t, false);
  save("job-1");
  const child = spawn(process.execPath, [worker, "work-next"], {
    cwd: app, env: {}, stdio: "ignore", timeout: 30_000, killSignal: "SIGKILL",
  });
  const done = once(child, "close");
  try {
    while (!existsSync(join(app, "loaded"))) {
      assert.equal(child.exitCode ?? child.signalCode, null, "worker stopped early");
      await sleep(20);
    }
    assert.equal(output(run("summary")), '{"pending":1,"completed":0}\n');
  } finally {
    writeFileSync(join(app, "release"), "");
    assert.deepEqual(await done, [0, null]);
  }
  assert.equal(output(run("summary")), '{"pending":0,"completed":1}\n');
});
