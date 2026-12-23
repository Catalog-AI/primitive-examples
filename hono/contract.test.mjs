// Replays every response example in openapi.json against the mounted routes.
// Run from this directory with: node --test contract.test.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { Hono } from "hono";
import { capacityApi } from "./app.ts";
import contract from "./openapi.json" with { type: "json" };

const resolve = (node) =>
  node.$ref ? node.$ref.slice(2).split("/").reduce((at, key) => at[key], contract) : node;
const route = contract.paths["/capacity/{id}"];
const path = "/capacity/" + route.parameters[0].example;
const input = route.post.requestBody.content["application/json"].example;
const examplesOf = (method, status) =>
  resolve(route[method].responses[status]).content["application/json"].examples;

test("the mounted API returns every documented example", async (t) => {
  // A synthetic job service on loopback. A null reply drops the connection.
  let reply = null;
  let calls = 0;
  const provider = createServer(async (req, res) => {
    calls++;
    for await (const _ of req); // Drain the request before answering.
    if (!reply) return req.socket.destroy();
    res.writeHead(reply.code, { "Content-Type": "application/json" });
    res.end(JSON.stringify(reply.value));
  });
  const db = new DatabaseSync(":memory:");
  t.after(() => {
    provider.closeAllConnections();
    provider.close();
    db.close();
  });
  provider.listen(0, "127.0.0.1");
  await once(provider, "listening");

  let owner = null; // Stands in for the host application's session lookup.
  const apiKey = randomUUID();
  const baseUrl = "http://127.0.0.1:" + provider.address().port;
  const mount = (target) => new Hono().route("/capacity", capacityApi({
    db, apiKey, baseUrl, target, authenticate: async () => owner,
  }));
  const app = mount("contract-v1");
  const get = () => app.request(path);
  const send = (body) => app.request(path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body,
  });
  const post = (value = input) => send(JSON.stringify(value));

  const unseen = new Set();
  for (const method of ["post", "get"])
    for (const status of Object.keys(route[method].responses))
      for (const name of Object.keys(examplesOf(method, status)))
        unseen.add(`${method} ${status} ${name}`);

  // Compare the status, whole JSON body and headers with one named example.
  async function matches(response, method, status, name) {
    const label = `${method} ${status} ${name}`;
    assert.equal(response.status, status, label);
    assert.match(response.headers.get("Content-Type") ?? "", /^application\/json/, label);
    assert.deepEqual(await response.json(), examplesOf(method, status)[name].value, label);
    const { headers } = resolve(route[method].responses[status]);
    for (const header of ["Cache-Control", "Location", "Retry-After"]) {
      const expected = headers[header] ? String(resolve(headers[header]).example) : null;
      assert.equal(response.headers.get(header), expected, `${label} ${header}`);
    }
    unseen.delete(label);
  }

  const run = examplesOf("post", 202).accepted.value.run;
  const report = examplesOf("get", 200).succeeded.value.result;
  const job = (status, output) => ({ id: run, job: "capacity", status, output });
  const failure = (code, retryAfterSeconds) => ({
    code, value: { error: { code: "SYNTHETIC", message: "Synthetic", retryAfterSeconds } },
  });
  const wait = resolve(route.post.responses[429]).headers["Retry-After"].example;

  // Rejected before anything is submitted.
  await matches(await post(), "post", 401, "signedOut");
  await matches(await get(), "get", 401, "signedOut");
  owner = "first";
  await matches(await get(), "get", 404, "notFound");
  const { minimum, maximum } = contract.components.schemas.PerMinute;
  for (const perMinute of [minimum - 1, maximum + 1, minimum + 0.5])
    await matches(await post({ perMinute }), "post", 400, "invalid");
  await matches(await post({ ...input, extra: true }), "post", 400, "invalid");
  await matches(await send("x".repeat(1025)), "post", 413, "tooLarge");
  assert.equal(calls, 0);

  // Saved, but unresolved. The same UUID survives each failure.
  reply = failure(429, wait);
  await matches(await post(), "post", 429, "limited");
  reply = failure(429);
  const noDelay = await post();
  assert.equal(noDelay.status, 429);
  assert.equal(noDelay.headers.get("Retry-After"), null);
  reply = null;
  await matches(await post(), "post", 503, "noReply");
  reply = failure(500);
  await matches(await post(), "post", 502, "badReply");
  const unresolved = calls;
  await matches(await get(), "get", 409, "unconfirmed");
  await matches(await post({ perMinute: input.perMinute + 1 }), "post", 409, "changed");
  assert.equal(calls, unresolved);

  // The first receipt has a Location. Reuse returns the same body without another call.
  reply = { code: 202, value: job("queued") };
  await matches(await post(), "post", 202, "accepted");
  const confirmed = calls;
  await matches(await post(), "post", 200, "reused");
  assert.equal(calls, confirmed);

  reply = { code: 200, value: job("queued") };
  await matches(await get(), "get", 200, "queued");
  for (const state of contract.components.schemas.WithoutResult.properties.status.enum) {
    reply = { code: 200, value: job(state) };
    const response = await get();
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: state });
  }
  reply = { code: 200, value: job("new-private-state") };
  const unknown = await get();
  assert.equal(unknown.status, 502);
  assert.deepEqual(await unknown.json(), { error: "Unknown job status" });
  reply = { code: 200, value: job("succeeded", report) };
  await matches(await get(), "get", 200, "succeeded");
  reply = failure(429, wait);
  await matches(await get(), "get", 429, "limited");
  reply = failure(500);
  await matches(await get(), "get", 502, "badReply");
  reply = null;
  await matches(await get(), "get", 503, "noReply");

  // A changed target and another account never reach the job service.
  const settled = calls;
  await matches(await mount("contract-v2").request(path), "get", 409, "changedTarget");
  owner = "second";
  await matches(await get(), "get", 404, "notFound");
  await matches(await post(), "post", 404, "notFound");
  assert.equal(calls, settled);

  assert.deepEqual([...unseen], [], "Every documented example must be exercised");
});
