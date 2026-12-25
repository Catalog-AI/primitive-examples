import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { forecast, parseForecastInput } from "./sdk/forecast/jobs/demand.ts";
import { routes } from "./routes.mts";

test("the bundled sales history produces a reproducible stock level", async () => {
  const file = new URL("./sdk/forecast/input.json", import.meta.url);
  const input = parseForecastInput(JSON.parse(await readFile(file, "utf8")));
  const result = await forecast(input, AbortSignal.timeout(5000));
  assert.equal(result.p90, 199);
});

test("a new client checks the user every time, including after sign-out", async () => {
  const origin = "https://shop.example";
  const id = "c3e67cce-85ea-44a4-a7ca-b7523cadca86";
  const context = { params: Promise.resolve({ id }) };
  const path = origin + "/api/forecasts";
  const post = (intent: string, source = origin) => new Request(
    intent === "approve" ? path + "/" + id + "/approve" : path, {
      method: "POST", headers: { origin: source, "x-forecast-intent": intent, "x-user-id": "other" },
    });
  const get = () => new Request(path + "/" + id);
  const calls: string[] = [];
  let user: string | null = "owner";
  let clients = 0;
  let checks = 0;
  let offline = false;
  const api = routes({
    origin, allowedUser: "owner",
    async createClient() {
      clients++;
      const current = user;
      return { auth: { async getUser() {
        checks++;
        if (offline) throw new Error("internal diagnostic");
        return { data: { user: current ? { id: current } : null }, error: null };
      } } };
    },
    app: {
      async review(owner) {
        calls.push("review " + owner);
        return {
          id, workspaceId: "w", projectId: "p", environment: "test", payload: "{}",
          versionId: "test", maxAttempts: 2, timeoutSeconds: 120,
          costMicroUsd: 12, maxCreditMicroUsd: 15, sharedCapMicroUsd: 15,
        };
      },
      async approve(owner, requestId) {
        calls.push("approve " + owner + " " + requestId);
        return Response.json({ state: "submitted" }, { status: 202 });
      },
      async status(owner, requestId) {
        calls.push("status " + owner + " " + requestId);
        return Response.json({ state: "succeeded", p90: 199 });
      },
    },
  });

  assert.equal((await api.review(post("review", "https://elsewhere.example"))).status, 403);
  assert.equal((await api.approve(post("review"), context)).status, 403);
  assert.equal((await api.approve(post("approve", "https://elsewhere.example"), context)).status, 403);
  assert.equal(clients, 0);
  const quote = await api.review(post("review"));
  assert.equal(quote.status, 201);
  assert.equal(quote.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(calls, ["review owner"]);
  assert.equal((await api.approve(post("approve"), context)).status, 202);
  user = null;
  assert.equal((await api.status(get(), context)).status, 404);
  user = "other";
  assert.equal((await api.review(post("review"))).status, 404);
  assert.equal((await api.approve(post("approve"), context)).status, 404);
  assert.equal((await api.status(get(), context)).status, 404);
  user = "owner";
  const reopened = await api.status(get(), context);
  assert.deepEqual(await reopened.json(), { state: "succeeded", p90: 199 });
  offline = true;
  const denied = await api.approve(post("approve"), context);
  assert.equal(denied.status, 503);
  assert.doesNotMatch(await denied.text(), /diagnostic/);
  assert.equal(clients, 8);
  assert.equal(checks, 8);
  assert.deepEqual(calls, ["review owner", "approve owner " + id, "status owner " + id]);
});
