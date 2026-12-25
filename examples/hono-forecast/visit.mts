// Synthetic sessions for app.request() only. Never mount this fixture on a server.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { watchForecast } from "./watch.mjs";
import { forecastRoutes } from "./routes.mts";

const [action] = process.argv.slice(2);
if (process.argv.length !== 3 || !["save", "read", "watch"].includes(action ?? "")) {
  throw new Error("Use node visit.mts save, read or watch");
}

const path = "/forecasts/november";
const approved = {
  key: "bf7385b4635e49938898853697a583d2",
  input: readFileSync(new URL("./forecast-worker/sample.json", import.meta.url)),
};

function visit(userId: string, options: { revoke?: boolean } = {}) {
  let checks = 0;
  return new Hono().route("/forecasts", forecastRoutes({
    async getSession() { return { userId }; },
    async validCsrf() { return true; },
    async findApproved(owner, revision) {
      if (owner !== "alex" || revision !== "november") return null;
      if (options.revoke && ++checks > 1) return null;
      return approved;
    },
  }));
}

if (action === "save") {
  await visit("alex").request(path, { method: "POST" });
  console.log("Discarded the reply. Check the save with node visit.mts read.");
} else if (action === "watch") {
  const app = visit("alex");
  const result = await watchForecast(async (signal) => {
    const response = await app.request(path, { method: "GET", signal });
    console.log("GET", response.status);
    return response;
  });
  if (result.status === "succeeded") {
    assert.equal(result.stockoutPercent, 6.23);
    console.log("6.23% stockout risk");
  } else if (result.status === "pending") {
    console.log("Still pending. Check later with node visit.mts read.");
  } else {
    throw new Error(`Stopped (${result.status}). Check access, the queue and input before doing anything else.`);
  }
} else {
  assert.equal((await visit("sam").request(path)).status, 404);
  const reply = await visit("alex").request(path);
  assert.equal(reply.headers.get("cache-control"), "private, no-store");
  if (reply.status === 202) {
    assert.deepEqual(await reply.json(), { status: "pending" });
    console.log("202 pending");
  } else if (reply.status === 200) {
    const denied = await visit("alex", { revoke: true }).request(path);
    assert.equal(denied.status, 404);
    assert.deepEqual(await denied.json(), { status: "not_found" });
    const data = await reply.json();
    assert.deepEqual(data, { status: "succeeded", result: { stockoutPercent: 6.23 } });
    console.log("200 succeeded, 6.23% stockout risk");
  } else {
    throw new Error(`GET returned ${reply.status}. Check the original queue and input. Do not resubmit.`);
  }
}
