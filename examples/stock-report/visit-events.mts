import assert from "node:assert/strict";
import { Hono } from "hono";
import { stockReportEvents } from "./events.mts";
import { stockReport } from "./reports.mts";

const [action, revision = "43"] = process.argv.slice(2);
if (!["before", "after"].includes(action) || !/^[1-9]\d{0,8}$/.test(revision)) {
  throw new Error("Use node visit-events.mts before|after [revision up to 9 digits]");
}

// Test sessions only. Use the same route for the receipt, the event and the download.
const app = new Hono();
let shop: string | null = "shop-a";
const report = stockReport({
  authenticate: async () => shop,
  readCount: async owner => owner === "shop-a" ? 300 : null,
});
app.on(["POST", "GET"], "/stock/:revision", stockReportEvents(report));

const path = "/stock/" + revision;
const watch = () => app.request(path + "?watch=1");
if (action === "before") {
  // A pending GET cannot confirm the count. Replay the lost POST before watching.
  const lost = await app.request(path, { method: "POST" });
  await lost.body?.cancel();
  const retry = await app.request(path, { method: "POST" });
  assert.equal(retry.status, 202, "Use a fresh revision");
  assert.equal(retry.headers.get("location"), path);
}
const state = action === "before" ? "pending" : "ready";
const event = await watch();
assert.equal(event.status, 200);
assert.equal(event.headers.get("cache-control"), "private, no-store");
assert.equal(event.headers.get("content-type"), "text/event-stream");
assert.equal(event.headers.has("content-disposition"), false);
assert.equal(await event.text(), `retry: 5000\ndata: ${state}\n\n`);

shop = "shop-b";
assert.equal((await watch()).status, 404);
shop = null;
assert.equal((await watch()).status, 401);
if (action === "after") {
  shop = "shop-a";
  const file = await app.request(path);
  assert.equal(file.status, 200);
  assert.equal(await file.text(), '{"stock":300,"stockouts":49173}');
}
console.log("data:", state);
