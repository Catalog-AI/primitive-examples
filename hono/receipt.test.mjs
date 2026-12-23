// From hono/, run: node --test receipt.test.mjs
import assert from "node:assert/strict";
import { getEventListeners, once } from "node:events";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { Hono } from "hono";
import { capacityApi } from "./app.ts";
import { waitForCapacity } from "./receipt.ts";

const id = "3f0c2b1e-7a54-4c1d-9e2f-0123456789ab";
const otherId = "3f0c2b1e-7a54-4c1d-9e2f-0123456789ac";
const run = "run_" + "1".repeat(32);
const endpoint = "https://api.test/capacity";
const url = `${endpoint}/${id}`;
const report = { perMinute: 70, days: 10_000, overloadedDays: 1036, peakBacklog: 281 };
const succeeded = { kind: "succeeded", result: report };

const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers });
const status = (value, headers) => json({ status: value }, 200, headers);
const done = (result = report) => json({ status: "succeeded", result });
const accepted = (headers = {}, body = { id, run }) =>
  json(body, 202, { Location: `/capacity/${id}`, ...headers });
const from = (response, address) => Object.defineProperty(response, "url", { value: address });
const stop = (reason, extra = {}) => ({ kind: "stopped", reason, ...extra });
const never = () => new Promise(() => {});
// A body that never closes. It sends text once, or on every pull with repeat.
function open(code, text = "{", repeat = false) {
  const body = { pulls: 0, released: false };
  const bytes = new TextEncoder().encode(text);
  body.response = new Response(new ReadableStream({
    pull(controller) {
      if (body.pulls++ === 0 || repeat) controller.enqueue(bytes);
    },
    cancel() { body.released = true; },
  }), { status: code, headers: { Location: `/capacity/${id}` } });
  return body;
}
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
};

// Fake time starts at 0. Replies are used in order, and any extra read is recorded too.
function start(t, replies, options = {}) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const calls = [];
  const outcome = waitForCapacity({
    endpoint, id, perMinute: 70, ...options,
    fetch: async (address, init) => {
      calls.push({ address, init, at: Date.now() });
      const reply = replies[calls.length - 1];
      return typeof reply === "function" ? reply() : reply;
    },
  });
  return { calls, outcome };
}

async function settle(t, outcome) {
  let value;
  outcome.then((result) => { value = result; }, () => {});
  for (let seconds = 0; seconds <= 700; seconds++) {
    await flush();
    if (value) return value;
    t.mock.timers.tick(1000);
  }
  return outcome;
}

const times = (calls) => calls.map((call) => call.at);

test("polls one URL with GET and honors server waits", async (t) => {
  const { calls, outcome } = start(t, [
    status("queued", { "Retry-After": "5" }),
    status("running", { "Retry-After": "Thu, 01 Jan 1970 00:00:12 GMT" }),
    status("running"),
    done(),
  ], { submission: accepted({ "Retry-After": "3" }) });
  assert.deepEqual(await settle(t, outcome), succeeded);
  assert.deepEqual(times(calls), [3000, 8000, 12_000, 14_000]);
  for (const { address, init } of calls) {
    assert.equal(address, url);
    assert.equal(init.method, "GET");
    assert.equal(init.redirect, "manual");
    assert.equal(init.body, undefined);
    assert.equal(init.headers, undefined);
  }
});

test("a repeated 200 or a saved ID reads at once", async (t) => {
  for (const submission of [json({ id, run }), undefined]) {
    const { calls, outcome } = start(t, [done()], { submission });
    assert.deepEqual(await settle(t, outcome), succeeded);
    assert.deepEqual(times(calls), [0]);
    t.mock.timers.reset();
  }
});

test("returns pending when the read budget is spent", async (t) => {
  const { calls, outcome } = start(t, Array.from({ length: 4 }, () => status("queued")), { maxReads: 3 });
  assert.deepEqual(await settle(t, outcome), { kind: "pending", retryAfterMs: 2000 });
  assert.deepEqual(times(calls), [0, 2000, 4000]);
});

test("returns pending without waiting past the time budget", async (t) => {
  const { calls, outcome } = start(t, [status("queued", { "Retry-After": "120" })]);
  assert.deepEqual(await settle(t, outcome), { kind: "pending", retryAfterMs: 120_000 });
  assert.equal(Date.now(), 0);
  assert.equal(calls.length, 1);
});

test("time budget ends a read that ignores its signal", async (t) => {
  const { calls, outcome } = start(t, [never], { maxMs: 5000 });
  assert.deepEqual(await settle(t, outcome), { kind: "pending", retryAfterMs: 2000 });
  assert.equal(Date.now(), 5000);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.signal.aborted, true);
});

for (const [name, reply] of [["a wait", status("queued")], ["a read", never]])
  test(`cancellation ends ${name}`, async (t) => {
    const controller = new AbortController();
    const { calls, outcome } = start(t, [reply], { signal: controller.signal });
    await flush();
    controller.abort();
    assert.deepEqual(await outcome, stop("cancelled"));
    t.mock.timers.tick(60_000);
    await flush();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].init.signal.aborted, true);
  });

test("an aborted signal prevents any read", async (t) => {
  const { calls, outcome } = start(t, [done()], { signal: AbortSignal.abort() });
  assert.deepEqual(await outcome, stop("cancelled"));
  assert.equal(calls.length, 0);
});

// Exact outcomes also prove that server text such as "private" is never returned.
const secret = { error: "private" };
const submissions = [
  ["503", json(secret, 503), { kind: "unresolved" }],
  ["502", json(secret, 502), { kind: "unresolved" }],
  ["429", json(secret, 429, { "Retry-After": "7" }), stop("rate_limited", { retryAfterMs: 7000 })],
  ["409", json(secret, 409), stop("changed")],
  ["401", json(secret, 401), stop("unauthorized")],
  ["400", json(secret, 400), stop("invalid_response")],
  ["another ID", accepted({}, { id: otherId, run }), stop("changed")],
  ["another path", accepted({ Location: `/capacity/${otherId}` }), stop("changed")],
  ["another origin", accepted({ Location: `https://evil.test/capacity/${id}` }), stop("changed")],
  ["no Location", json({ id, run }, 202), stop("invalid_response")],
  ["bad run", accepted({}, { id, run: "private" }), stop("invalid_response")],
  ["extra field", accepted({}, { id, run, extra: "private" }), stop("invalid_response")],
  ["foreign response", from(accepted(), "https://evil.test/"), stop("redirected")],
];
for (const [name, submission, expected] of submissions)
  test(`submission with ${name} sends no read`, async (t) => {
    const { calls, outcome } = start(t, [done()], { submission });
    assert.deepEqual(await settle(t, outcome), expected);
    assert.equal(calls.length, 0);
  });

const reads = [
  ["unconfirmed", json({ status: "unconfirmed" }, 409), { kind: "unresolved" }],
  ["failed", status("failed"), { kind: "failed", status: "failed" }],
  ["cancelled", status("cancelled"), { kind: "failed", status: "cancelled" }],
  ["timed_out", status("timed_out"), { kind: "failed", status: "timed_out" }],
  ["a state outside the SDK union", status("canceled"), stop("unknown_status")],
  ["429 and a huge wait", json(secret, 429, { "Retry-After": "9".repeat(400) }),
    stop("rate_limited", { retryAfterMs: 2_147_483_647 })],
  ["429 and a malformed wait", json(secret, 429, { "Retry-After": "1.5" }), stop("rate_limited")],
  ["a body at the limit", new Response(JSON.stringify({ status: "succeeded", result: report }).padEnd(1024)), succeeded],
  ["a body over the limit", new Response(JSON.stringify({ status: "succeeded", result: report }).padEnd(1025)),
    stop("invalid_response")],
  ["changed target", json(secret, 409), stop("changed")],
  ["changed input", done({ ...report, perMinute: 69 }), stop("changed")],
  ["429", json(secret, 429, { "Retry-After": "7" }), stop("rate_limited", { retryAfterMs: 7000 })],
  ["401", json(secret, 401), stop("unauthorized")],
  ["404", json(secret, 404), stop("not_found")],
  ["502", json(secret, 502), stop("server_error")],
  ["redirect", new Response(null, { status: 302, headers: { Location: "https://evil.test/" } }), stop("redirected")],
  ["foreign response", from(done(), "https://evil.test/"), stop("redirected")],
  ["network error", () => { throw new Error("private"); }, stop("network")],
  ["unknown status", status("private"), stop("unknown_status")],
  ["missing result", status("succeeded"), stop("invalid_response")],
  ["extra result field", done({ ...report, extra: "private" }), stop("invalid_response")],
  ["out of range result", done({ ...report, overloadedDays: 10_001 }), stop("invalid_response")],
  ["result while queued", json({ status: "queued", result: report }), stop("invalid_response")],
  ["non-JSON", new Response("private"), stop("invalid_response")],
];
for (const [name, reply, expected] of reads)
  test(`read with ${name} ends polling`, async (t) => {
    const { calls, outcome } = start(t, [reply, done()]);
    assert.deepEqual(await settle(t, outcome), expected);
    assert.equal(calls.length, 1);
  });

test("every pending SDK state keeps polling", async (t) => {
  const states = ["queued", "starting", "running", "retry_wait", "cancel_requested"];
  const { calls, outcome } = start(t, [...states.map((state) => status(state)), done()]);
  assert.deepEqual(await settle(t, outcome), succeeded);
  assert.deepEqual(times(calls), [0, 2000, 4000, 6000, 8000, 10_000]);
});

test("a wait that ends after the deadline starts no read", async (t) => {
  const { calls, outcome } = start(t, [status("queued", { "Retry-After": "4" }), done()], { maxMs: 5000 });
  await flush();
  t.mock.timers.tick(10_000); // Both timers fire late, with the wait first.
  assert.deepEqual(await outcome, { kind: "pending", retryAfterMs: 2000 });
  await flush();
  assert.equal(calls.length, 1);
});

test("a wait already served is not reported again", async (t) => {
  const { calls, outcome } = start(t, [status("queued", { "Retry-After": "4" }), never], { maxMs: 5000 });
  assert.deepEqual(await settle(t, outcome), { kind: "pending", retryAfterMs: 2000 });
  assert.deepEqual(times(calls), [0, 4000]);
});

// These fetches ignore their signal, so the client itself must cancel each body.
// Status 202 is the submission. The others are reads.
const reply = (t, body, code, options = {}) =>
  start(t, [body.response], { submission: code === 202 ? body.response : undefined, ...options });

for (const code of [202, 200, 409])
  test(`an endless ${code} body stops at the limit`, async (t) => {
    for (const [text, maxPulls] of [[" ".repeat(512), 4], ["", 1030]]) {
      const body = open(code, text, true);
      const { outcome } = reply(t, body, code);
      assert.deepEqual(await settle(t, outcome), stop("invalid_response"));
      assert.equal(body.released, true);
      assert.ok(body.pulls <= maxPulls, `${body.pulls} pulls`);
      t.mock.timers.reset();
    }
  });

for (const code of [202, 200])
  test(`a stalled ${code} body is released on cancellation and at the deadline`, async (t) => {
    for (const cancel of [true, false]) {
      const controller = new AbortController();
      const body = open(code);
      const { outcome } = reply(t, body, code, { maxMs: 5000, signal: controller.signal });
      await flush();
      if (cancel) controller.abort();
      else t.mock.timers.tick(5000);
      assert.deepEqual(await outcome, cancel ? stop("cancelled") : { kind: "pending", retryAfterMs: 2000 });
      assert.equal(body.released, true);
      assert.equal(getEventListeners(controller.signal, "abort").length, 0);
      t.mock.timers.reset();
    }
  });

test("unread bodies are released", async (t) => {
  const refusedRead = open(502);
  const refusedSubmission = open(503);
  const unused = open(202);
  for (const [body, replies, options, expected] of [
    [refusedRead, [refusedRead.response], {}, stop("server_error")],
    [refusedSubmission, [], { submission: refusedSubmission.response }, { kind: "unresolved" }],
    [unused, [], { submission: unused.response, signal: AbortSignal.abort() }, stop("cancelled")],
  ]) {
    const { outcome } = start(t, replies, options);
    assert.deepEqual(await settle(t, outcome), expected);
    assert.equal(body.released, true);
    t.mock.timers.reset();
  }
});

test("a reply that arrives after cancellation is released", async (t) => {
  const controller = new AbortController();
  const late = open(200);
  let deliver;
  const { calls, outcome } = start(t, [() => new Promise((resolve) => { deliver = resolve; })],
    { signal: controller.signal });
  await flush();
  controller.abort();
  assert.deepEqual(await outcome, stop("cancelled"));
  deliver(late.response);
  await flush();
  assert.equal(late.released, true);
  assert.equal(calls.length, 1);
});

test("a confirmed run cannot become unconfirmed", async (t) => {
  const { outcome } = start(t, [json({ status: "unconfirmed" }, 409)], { submission: accepted() });
  assert.deepEqual(await settle(t, outcome), stop("changed"));
});

test("rejects unsafe options before reading", async () => {
  const fetch = () => assert.fail("unexpected read");
  for (const bad of [
    { endpoint: "https://user:pass@api.test/capacity" }, { endpoint: "/capacity" },
    { id: "../other" }, { perMinute: 101 }, { maxReads: Infinity }, { maxMs: 0 }, { intervalMs: 0 },
  ]) await assert.rejects(waitForCapacity({ endpoint, id, perMinute: 70, fetch, ...bad }));
});

// Real Hono routes, SDK and SQLite. As in demo.ts, the provider is a loopback fixture.
test("works with the mounted API through app.request", async () => {
  let online = false;
  let output;
  let posts = 0;
  const provider = createServer((req, res) => {
    req.resume();
    const send = (code, value) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    };
    if (req.method === "POST") posts++;
    if (!online) return send(500, { error: { code: "DOWN", message: "private" } });
    if (req.method === "POST") return send(202, { id: run, job: "capacity", status: "queued" });
    send(200, { id: run, job: "capacity", status: output ? "succeeded" : "queued", output });
  });
  const db = new DatabaseSync(":memory:");
  try {
    provider.listen(0, "127.0.0.1");
    await once(provider, "listening");
    const app = new Hono().route("/capacity", capacityApi({
      db, apiKey: "00000000-0000-4000-8000-000000000000", baseUrl: `http://127.0.0.1:${provider.address().port}`, target: "local-v1",
      authenticate: async (request) => request.headers.get("X-Test-User"), // Test fixture only.
    }));
    const as = (user) => (address, init) =>
      app.request(address, { ...init, headers: { ...init.headers, "X-Test-User": user } });
    const local = "http://localhost/capacity";
    const submit = () => as("first")(`${local}/${id}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ perMinute: 70 }),
    });
    const wait = (options = {}) =>
      waitForCapacity({ endpoint: local, id, perMinute: 70, fetch: as("first"), maxReads: 1, ...options });

    assert.deepEqual(await wait({ submission: await submit() }), { kind: "unresolved" });
    assert.deepEqual(await wait(), { kind: "unresolved" });
    assert.equal(posts, 1);

    online = true;
    const first = await submit();
    assert.equal(first.status, 202);
    assert.deepEqual(await wait({ submission: first }), { kind: "pending", retryAfterMs: 2000 });

    output = report;
    const repeat = await submit();
    assert.equal(repeat.status, 200);
    assert.deepEqual(await wait({ submission: repeat }), succeeded);
    assert.deepEqual(await wait({ fetch: as("other") }), stop("not_found"));
    assert.equal(posts, 2);
  } finally {
    provider.closeAllConnections();
    provider.close();
    db.close();
  }
});
