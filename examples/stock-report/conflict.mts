import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { hash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { stockReport } from "./reports.mts";

// Stop before saving anything if this queue has ever been used.
const worker = join(import.meta.dirname, "first-job-stock", "worker.mjs");
const queue = join(import.meta.dirname, "first-job-stock", "requests.sqlite");
if (existsSync(queue)) throw new Error("Queue already used. Run this demo in a new directory.");

// Test sessions only. The random shop gives this run a job ID no other request shares.
const merchant = "demo-" + randomUUID();
const revision = "41";
const path = "/stock/" + revision;
const id = hash("sha256", JSON.stringify([merchant, revision]), "hex");
let shop = merchant;
let count = 300;
const app = new Hono();
app.on(["POST", "GET"], "/stock/:revision", stockReport({
  authenticate: async () => shop,
  readCount: async owner => owner === merchant ? count : null,
}));
const post = () => app.request(path, { method: "POST" });

async function checkConflict() {
  count = 301;
  const reply = await post();
  assert.equal(reply.status, 409);
  assert.equal(await reply.text(), '{"error":"revision_conflict"}');
  assert.equal(reply.headers.get("cache-control"), "private, no-store");
  assert.equal(reply.headers.has("location"), false);
  count = 300;
}

async function checkOtherShop() {
  shop = "demo-other";
  assert.equal((await post()).status, 404);
  assert.equal((await app.request(path)).status, 404);
  shop = merchant;
}

// Before pickup, an identical retry is still accepted and a changed count is not.
assert.equal((await post()).status, 202);
assert.ok(existsSync(queue), "The new-queue check looked in the wrong place");
await checkConflict();
await checkOtherShop();
const retry = await post();
assert.equal(retry.status, 202);
assert.equal(retry.headers.get("location"), path);
assert.equal((await app.request(path)).status, 202);
console.log("before: same count 202, changed count 409, other shop 404");

// Run only the job saved above. Never use plain work-next here.
execFileSync(process.execPath, [worker, "work-next", "--id", id], {
  cwd: import.meta.dirname,
  env: {},
  timeout: 30_000,
  stdio: ["ignore", "ignore", "inherit"],
});

// After completion, the original count and its report are unchanged.
await checkConflict();
await checkOtherShop();
const done = await post();
assert.equal(done.status, 303);
assert.equal(done.headers.get("location"), path);
const report = await app.request(path);
assert.equal(report.status, 200);
assert.equal(await report.text(), '{"stock":300,"stockouts":49173}');
console.log("after: same count 303, changed count 409, other shop 404, report still 300");
