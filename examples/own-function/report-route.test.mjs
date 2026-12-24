import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

test("the route saves one job and rechecks access before returning its result", async t => {
  const cwd = mkdtempSync(join(tmpdir(), "report route "));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, "src"));
  for (const file of ["report-route.mjs", "sample.json", "src/report.ts"]) {
    copyFileSync(new URL(file, import.meta.url), join(cwd, file));
  }

  function run(args) {
    const child = spawnSync(process.execPath, args, {
      cwd, env: { TEMP: cwd, TMPDIR: cwd }, encoding: "utf8", timeout: 10_000,
    });
    assert.ifError(child.error);
    assert.equal(child.status, 0, child.stderr);
    return child.stdout;
  }

  const cli = fileURLToPath(new URL("../first-worker.mjs", import.meta.url));
  run([cli, "--init", "--from", "./src/report.ts#buildReport"]);
  // The adapter needs the generated client, so import the copy beside it.
  const { createReportHandler } = await import(pathToFileURL(join(cwd, "report-route.mjs")).href);

  const worker = "first-job/worker.mjs";
  const id = "report-1";
  const sample = readFileSync(join(cwd, "sample.json"));
  const changed = Buffer.from(JSON.stringify({ ...JSON.parse(sample), budgetMs: 300 }));
  const allow = (input = sample, key = id) => ({ key, input: Uint8Array.from(input) });
  const refuse = () => null;
  const fail = () => { throw new Error("Synthetic approval failure"); };

  // Recreate the handler for each request, including after a lost reply.
  async function send(method, lookup = allow, body) {
    const calls = [];
    const request = new Request("http://localhost/report", { method, body });
    const response = await createReportHandler(async (received, action) => {
      calls.push({ received, action });
      return lookup();
    })(request);
    assert.ok(calls.every((call, i) => call.received === request &&
      call.action === (method === "POST" && i === 0 ? "save" : "read")));
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    return { status: response.status, text: await response.text() };
  }

  function checkCounts(expected) {
    const { pending, completed } = JSON.parse(run([worker, "summary"]));
    assert.deepEqual({ pending, completed }, expected);
  }

  const files = () => readdirSync(cwd, { recursive: true }).sort();
  const before = files();
  assert.equal((await send("GET")).status, 503);
  assert.deepEqual(files(), before, "an early GET must not create a queue");
  for (const method of ["GET", "POST"]) {
    assert.equal((await send(method, refuse)).status, 404);
    assert.equal((await send(method, fail)).status, 503);
  }
  assert.equal((await send("POST", allow, "{}")).status, 400);
  assert.equal((await send("PUT")).status, 405);
  assert.equal((await send("POST", () => allow(Buffer.from("{}")))).status, 503);
  assert.deepEqual(files(), before, "a rejected request must not create a queue");

  await send("POST"); // Discard this reply, then recover with a read.
  for (const method of ["GET", "POST"]) {
    const { status, text } = await send(method);
    assert.equal(status, 202);
    assert.equal(JSON.parse(text).status, "pending");
    checkCounts({ pending: 1, completed: 0 });
  }
  for (const method of ["GET", "POST"]) {
    assert.equal((await send(method, () => allow(changed))).status, 409);
  }

  const receipt = JSON.parse(run([worker, "work-next", "--id", id]));
  assert.equal(receipt.id, id);
  assert.equal(receipt.status, "succeeded");
  const done = await send("GET");
  assert.equal(done.status, 200);
  const saved = JSON.parse(done.text);
  assert.equal(saved.status, "succeeded");
  assert.deepEqual(saved.result, { region: "São Paulo", requests: 20, p95Ms: 260, overBudget: 2 });

  assert.deepEqual(await send("POST"), done);
  assert.equal((await send("GET", () => allow(changed))).status, 409);

  // Approve the first read only. Changed input or a new key means a stale revision.
  const stale = [() => allow(changed), () => allow(sample, "report-2")];
  for (const later of [refuse, fail, ...stale]) {
    let reads = 0;
    const { status, text } = await send("GET", () => reads++ ? later() : allow());
    assert.ok(reads > 1, "a completed result needs a second access check");
    if (later === refuse) assert.equal(status, 404);
    else if (later === fail) assert.equal(status, 503);
    else assert.ok(status >= 400);
    assert.doesNotMatch(text, /São Paulo|p95Ms/);
  }
  checkCounts({ pending: 0, completed: 1 });
});
