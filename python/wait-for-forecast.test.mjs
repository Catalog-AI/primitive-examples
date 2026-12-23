// Offline tests with a fake fetch, origin and clock.
import assert from "node:assert/strict";
import { test } from "node:test";
import { waitForForecast } from "./wait-for-forecast.mjs";

const ORIGIN = "https://shop.example";
const PATH = "/forecasts/revision-1";
const URL_ = ORIGIN + PATH;
const MINUTE = 60_000;
const PRIVATE = "private service detail";
const DONE = { state: "succeeded", stock: 300, result: { stockouts: 49415 } };

globalThis.location = { origin: ORIGIN };

function reply(body, { status = 200, retry, location } = {}) {
  const headers = new Headers();
  if (retry !== undefined) headers.set("Retry-After", retry);
  if (location !== undefined) headers.set("Location", location);
  return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
}

const pending = (retry = "5") => reply({ state: "pending", stock: 300 }, { retry });

// A constructed Response has no URL, so add the fields a browser would set.
function receipt({ status = 202, retry = "5", location = PATH, url = URL_, redirected = false } = {}) {
  const response = reply(
    { state: "pending", stock: 300 },
    { status, retry: retry ?? undefined, location: location ?? undefined },
  );
  return Object.defineProperties(response, {
    url: { value: url },
    redirected: { value: redirected },
  });
}

// Each reply is a Response, or a function of the request's signal.
function setup(t, ...replies) {
  let now = 0;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(Date, "now", () => now);
  const { mock } = t.mock.method(globalThis, "fetch", async (url, options) => {
    const next = replies.shift();
    return typeof next === "function" ? next(options.signal) : next;
  });
  return {
    requests: () => mock.calls.map(({ arguments: [url, options] }) => ({ url, ...options })),
    async advance(ms, asleep = 0) {
      now += ms + asleep;
      t.mock.timers.tick(ms);
      for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

// Handle rejection at once, because the clock advances before each assertion.
const start = (response = receipt(), options = {}, path = PATH) =>
  waitForForecast(response, path, { timeoutMs: MINUTE, ...options }).then(
    (value) => ({ value }),
    (error) => ({ error }),
  );

const untilAbort = (signal) =>
  new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));

test("importing sends nothing", async (t) => {
  const { requests } = setup(t);
  await import("./wait-for-forecast.mjs?fresh");
  assert.equal(requests().length, 0);
});

test("one POST, then GETs after each Retry-After until done", async (t) => {
  const { requests, advance } = setup(t, receipt(), pending("7"), reply(DONE));
  const accepted = await fetch(PATH, { method: "POST" });
  const outcome = start(accepted);

  await advance(4_999);
  assert.equal(requests().length, 1);
  await advance(1);
  assert.equal(requests().length, 2);
  await advance(6_999);
  assert.equal(requests().length, 2);
  await advance(1);
  assert.deepEqual(await outcome, { value: DONE });
  assert.equal(accepted.bodyUsed, false);

  await advance(MINUTE);
  const [post, ...gets] = requests();
  assert.equal(post.method, "POST");
  assert.equal(gets.length, 2);
  for (const { signal, ...request } of gets) {
    assert.ok(signal instanceof AbortSignal);
    assert.deepEqual(request, {
      url: URL_,
      method: "GET",
      mode: "same-origin",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
    });
  }
});

test("accepts the full known URL and ignores the submission query", async (t) => {
  const { requests, advance } = setup(t, reply(DONE));
  const outcome = start(receipt({ url: URL_ + "?source=button" }), {}, URL_);
  await advance(5_000);
  assert.deepEqual(await outcome, { value: DONE });
  assert.equal(requests()[0].url, URL_);
});

for (const state of ["ready", "unconfirmed", "cancelled", "failed", "timed_out"]) {
  test(`stops on ${state} and returns it unchanged`, async (t) => {
    const { requests, advance } = setup(t, reply({ state, stock: 300 }));
    const outcome = start();
    await advance(5_000);
    assert.deepEqual(await outcome, { value: { state, stock: 300 } });
    await advance(MINUTE);
    assert.equal(requests().length, 1);
  });
}

test("cancel before or during a wait sends no GET", async (t) => {
  const { requests, advance } = setup(t);
  const reason = new Error("User left");
  assert.equal((await start(receipt(), { signal: AbortSignal.abort(reason) })).error, reason);

  const user = new AbortController();
  const outcome = start(receipt(), { signal: user.signal });
  await advance(4_999);
  user.abort();
  assert.equal((await outcome).error.name, "AbortError");
  await advance(MINUTE);
  assert.equal(requests().length, 0);
});

test("cancel during a GET stops it and later polling", async (t) => {
  const { requests, advance } = setup(t, untilAbort);
  const user = new AbortController();
  const outcome = start(receipt(), { signal: user.signal });
  await advance(5_000);
  assert.equal(requests().length, 1);
  user.abort();
  assert.equal((await outcome).error, user.signal.reason);
  await advance(MINUTE);
  assert.equal(requests().length, 1);
});

test("the deadline limits a long Retry-After", async (t) => {
  const { requests, advance } = setup(t);
  const outcome = start(receipt({ retry: "9".repeat(400) }));
  await advance(MINUTE);
  assert.equal((await outcome).error.name, "TimeoutError");
  assert.equal(requests().length, 0);
});

test("the deadline covers all polls and a stalled body", async (t) => {
  const stalled = (signal) =>
    new Response(
      new ReadableStream({
        start: (body) => signal.addEventListener("abort", () => body.error(signal.reason)),
      }),
    );
  const { requests, advance } = setup(t, pending(), stalled);
  const outcome = start(receipt(), { timeoutMs: 12_000 });
  await advance(5_000);
  await advance(5_000);
  assert.equal(requests().length, 2);
  await advance(2_000);
  assert.equal((await outcome).error.name, "TimeoutError");
  await advance(MINUTE);
  assert.equal(requests().length, 2);
});

test("a timer that runs after the deadline sends no GET", async (t) => {
  const { requests, advance } = setup(t);
  const outcome = start();
  await advance(5_000, MINUTE);
  assert.equal((await outcome).error.name, "TimeoutError");
  assert.equal(requests().length, 0);
});

test("a late body cannot beat a delayed timeout callback", async (t) => {
  let finish;
  const { requests, advance } = setup(t, () => new Promise((resolve) => { finish = resolve; }));
  const outcome = start();
  await advance(5_000);
  assert.equal(requests().length, 1);
  await advance(0, MINUTE);
  finish(reply(DONE));
  assert.equal((await outcome).error.name, "TimeoutError");
  assert.equal(requests().length, 1);
});

test("a receipt that does not match sends no GET", async (t) => {
  const { requests } = setup(t);
  for (const change of [
    { location: "/forecasts/revision-2" },
    { location: URL_ },
    { location: "https://attacker.example" + PATH },
    { location: "//attacker.example" + PATH },
    { location: PATH + "?owner=10" },
    { location: PATH + "#part" },
    { location: null },
    { url: ORIGIN + "/forecasts/revision-2" },
    { url: "https://attacker.example" + PATH },
    { url: "" },
    { redirected: true },
    { status: 200 },
    { status: 409 },
    ...[null, "0", "-1", "1.5", "5, 5", "Tue, 22 Dec 2026 12:00:00 GMT"].map((retry) => ({ retry })),
  ]) {
    const { error } = await start(receipt(change));
    assert.ok(error instanceof Error, JSON.stringify(change));
  }
  assert.equal(requests().length, 0);
});

test("an unsafe known path or missing deadline sends no GET", async (t) => {
  const { requests } = setup(t);
  for (const path of [
    PATH + "?owner=10",
    PATH + "#part",
    "/other/.." + PATH,
    PATH.slice(1),
    "//attacker.example" + PATH,
    "https://attacker.example" + PATH,
    ORIGIN + "//attacker.example" + PATH,
    null,
  ]) {
    const { error } = await start(receipt(), {}, path);
    assert.match(error.message, /known status path/, String(path));
  }
  for (const timeoutMs of [undefined, 0, -1, 1.5, NaN, Infinity, 2 ** 31]) {
    const { error } = await start(receipt(), { timeoutMs });
    assert.ok(error instanceof RangeError, String(timeoutMs));
  }
  assert.equal(requests().length, 0);
});

for (const status of [202, 401, 403, 404, 409, 429, 500, 503]) {
  test(`HTTP ${status} after a pending reply stops polling`, async (t) => {
    const denied = reply({ error: PRIVATE }, { status, retry: "1" });
    const { requests, advance } = setup(t, pending(), denied);
    const outcome = start();
    await advance(5_000);
    await advance(5_000);
    const { error } = await outcome;
    assert.equal(error.status, status);
    assert.equal(error.message, `Forecast status returned HTTP ${status}.`);
    await advance(MINUTE);
    assert.equal(requests().length, 2);
  });
}

for (const [name, invalid] of Object.entries({
  "network or redirect failure": () => Promise.reject(new TypeError(PRIVATE)),
  "non-JSON reply": reply(PRIVATE),
  "null reply": reply(null),
  "missing state": reply({ error: PRIVATE }),
  "nonstring state": reply({ state: 1 }),
  "unknown state": reply({ state: PRIVATE }),
  "pending without Retry-After": reply({ state: "pending" }),
  "pending with zero Retry-After": pending("0"),
})) {
  test(`${name} stops polling`, async (t) => {
    const { requests, advance } = setup(t, invalid);
    const outcome = start();
    await advance(5_000);
    const { error } = await outcome;
    assert.ok(error instanceof Error);
    assert.ok(!error.message.includes(PRIVATE));
    assert.equal(error.cause, undefined);
    await advance(MINUTE);
    assert.equal(requests().length, 1);
  });
}
