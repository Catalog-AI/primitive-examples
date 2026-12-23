import assert from "node:assert/strict";
import { Hono } from "hono";
import { stockReport } from "./reports.mts";

const [action, revision = "41"] = process.argv.slice(2);
if (!["request", "download"].includes(action) || !["41", "42"].includes(revision)) {
  throw new Error("Use node visit.mts request|download [41|42]");
}

// Test sessions only. Two separate stock counts happened to record 300 units.
function shop(id: string) {
  const app = new Hono();
  app.on(["POST", "GET"], "/stock/:revision", stockReport({
    authenticate: async () => id,
    readCount: async (owner, rev) =>
      owner === "shop-a" && ["41", "42"].includes(rev) ? 300 : null,
  }));
  return app;
}

const path = "/stock/" + revision;
const a = shop("shop-a");
const b = shop("shop-b");
assert.equal((await b.request(path)).status, 404);
if (action === "request") {
  const saved = await a.request(path, { method: "POST" });
  assert.ok(saved.status === 202 || saved.status === 303);
  assert.equal(saved.headers.get("location"), path);
  console.log(saved.status, path);
} else {
  const report = await a.request(path);
  assert.equal(report.headers.get("cache-control"), "private, no-store");
  assert.equal(report.status, 200, "Check the request and run the worker first");
  assert.equal(report.headers.get("content-disposition"), 'attachment; filename="stock-report.json"');
  const json = await report.text();
  assert.equal(json, '{"stock":300,"stockouts":49173}');
  console.log(json);
}
