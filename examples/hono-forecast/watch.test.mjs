import assert from "node:assert/strict";
import test from "node:test";
import { watchForecast } from "./watch.mjs";

const readLimit = 10_000;
const pending = { status: "pending" };
const success = (stockoutPercent) => ({ status: "succeeded", result: { stockoutPercent } });

function reply(status, data, type = "application/json; charset=UTF-8") {
  const body = typeof data === "string" ? data : JSON.stringify(data);
  return new Response(body, { status, headers: { "content-type": type } });
}

// Calls onRead when the client starts reading the body, then never sends any.
function hungBody(onRead) {
  const body = new ReadableStream({ pull: onRead }, { highWaterMark: 0 });
  return new Response(body, { headers: { "content-type": "application/json" } });
}

// Retry delays run at once by default. Read limits run only through expire().
function fakeTimers(t, onDelay = queueMicrotask) {
  const active = new Map();
  const delays = [];
  let lastId = 0;
  function fire(id) {
    const timer = active.get(id);
    active.delete(id);
    timer?.run();
  }
  t.mock.method(globalThis, "setTimeout", (run, ms) => {
    const id = ++lastId;
    active.set(id, { run, ms });
    if (ms !== readLimit) {
      delays.push(ms);
      onDelay(() => fire(id));
    }
    return id;
  });
  t.mock.method(globalThis, "clearTimeout", (id) => { active.delete(id); });
  return {
    active,
    delays,
    expire() {
      const ids = [...active].filter(([, timer]) => timer.ms === readLimit).map(([id]) => id);
      assert.equal(ids.length, 1);
      fire(ids[0]);
    },
  };
}

test("returns valid percentages after one read", async (t) => {
  const timers = fakeTimers(t);
  for (const percent of [0, 0.29, 6.23, 100]) {
    const read = t.mock.fn(async () => reply(200, success(percent)));
    assert.deepEqual(await watchForecast(read), { status: "succeeded", stockoutPercent: percent });
    assert.equal(read.mock.callCount(), 1);
  }
  assert.deepEqual(timers.delays, []);
  assert.equal(timers.active.size, 0);
});

test("polls pending in series until success", async (t) => {
  const timers = fakeTimers(t);
  const replies = [reply(202, pending), reply(202, pending), reply(200, success(6.23))];
  let running = 0;
  const read = t.mock.fn(async () => {
    assert.equal(++running, 1);
    await Promise.resolve();
    running--;
    return replies.shift();
  });
  assert.deepEqual(await watchForecast(read), { status: "succeeded", stockoutPercent: 6.23 });
  assert.equal(read.mock.callCount(), 3);
  assert.deepEqual(timers.delays, [1_000, 2_000]);
});

test("stops at five pending reads", async (t) => {
  const timers = fakeTimers(t);
  const read = t.mock.fn(async () => reply(202, pending));
  assert.deepEqual(await watchForecast(read), { status: "pending" });
  assert.equal(read.mock.callCount(), 5);
  assert.deepEqual(timers.delays, [1_000, 2_000, 4_000, 8_000]);
  assert.equal(timers.active.size, 0);
});

const redirected = reply(200, success(1));
Object.defineProperty(redirected, "redirected", { value: true });
for (const [code, status] of [[404, "not_found"], [409, "conflict"]]) {
  test("stops on " + status + " without another read", async (t) => {
    const timers = fakeTimers(t);
    const read = t.mock.fn(async () => reply(code, { status }));
    assert.deepEqual(await watchForecast(read), { status });
    assert.equal(read.mock.callCount(), 1);
    assert.equal(timers.active.size, 0);
  });
}
const rejected = {
  "missing approval with result": reply(404, success(1)),
  "wrong conflict status": reply(409, { status: "not_found" }),
  "pending with status 404": reply(404, pending),
  "access error with extra detail": reply(404, { status: "not_found", account: 3 }),
  "503 unknown": reply(503, { status: "unknown" }),
  "503": reply(503, pending),
  "302": reply(302, pending),
  "followed redirect": redirected,
  "200 pending": reply(200, pending),
  "202 succeeded": reply(202, success(1)),
  "201 succeeded": reply(201, success(1)),
  "wrong content type": reply(200, success(1), "text/html"),
  "invalid JSON": reply(200, "<html>"),
  "null JSON": reply(200, "null"),
  "extra pending field": reply(202, { ...pending, url: "/elsewhere" }),
  "extra result field": reply(200, { status: "succeeded", result: { stockoutPercent: 1, x: 1 } }),
  "missing result": reply(200, { status: "succeeded" }),
  "negative percent": reply(200, success(-0.01)),
  "percent over 100": reply(200, success(100.01)),
  "string percent": reply(200, success("6.23")),
  "null percent": reply(200, success(null)),
  "infinite percent": reply(200, '{"status":"succeeded","result":{"stockoutPercent":1e999}}'),
  "unrounded percent": reply(200, success(6.234)),
};
for (const [name, response] of Object.entries(rejected)) {
  test(`stops on ${name}`, async (t) => {
    const timers = fakeTimers(t);
    const read = t.mock.fn(async () => response);
    assert.deepEqual(await watchForecast(read), { status: "unknown" });
    assert.equal(read.mock.callCount(), 1);
    assert.equal(read.mock.calls[0].arguments[0].aborted, true); // Unread bodies are released.
    assert.equal(timers.active.size, 0);
  });
}

test("does not retry transport loss after pending", async (t) => {
  fakeTimers(t);
  const replies = [async () => reply(202, pending), async () => { throw new TypeError("lost"); }];
  const read = t.mock.fn(() => replies.shift()());
  assert.deepEqual(await watchForecast(read), { status: "unknown" });
  assert.equal(read.mock.callCount(), 2);
});

test("does not read when already aborted", async (t) => {
  const read = t.mock.fn();
  assert.deepEqual(await watchForecast(read, AbortSignal.abort()), { status: "cancelled" });
  assert.equal(read.mock.callCount(), 0);
});

test("abort beats a result that arrives from a read ignoring its signal", async (t) => {
  const timers = fakeTimers(t);
  for (const abortFirst of [true, false]) {
    const controller = new AbortController();
    const late = Promise.withResolvers();
    const outcome = watchForecast(() => late.promise, controller.signal);
    if (abortFirst) controller.abort();
    late.resolve(reply(200, success(1)));
    controller.abort();
    assert.deepEqual(await outcome, { status: "cancelled" });
  }
  assert.equal(timers.active.size, 0);
});

test("abort ends a hung body", async (t) => {
  fakeTimers(t);
  const controller = new AbortController();
  const read = async () => hungBody(() => controller.abort());
  assert.deepEqual(await watchForecast(read, controller.signal), { status: "cancelled" });
});

test("abort ends a delay without another read", async (t) => {
  const controller = new AbortController();
  const timers = fakeTimers(t, () => queueMicrotask(() => controller.abort()));
  const read = t.mock.fn(async () => reply(202, pending));
  assert.deepEqual(await watchForecast(read, controller.signal), { status: "cancelled" });
  assert.equal(read.mock.callCount(), 1);
  assert.equal(timers.active.size, 0);
});

test("the read limit ends hung headers and a hung body", async (t) => {
  const timers = fakeTimers(t);
  const headers = watchForecast((signal) => new Promise((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason));
  }));
  timers.expire();
  assert.deepEqual(await headers, { status: "unknown" });
  const reading = Promise.withResolvers();
  const body = watchForecast(async () => hungBody(() => reading.resolve()));
  await reading.promise;
  timers.expire();
  assert.deepEqual(await body, { status: "unknown" });
});
