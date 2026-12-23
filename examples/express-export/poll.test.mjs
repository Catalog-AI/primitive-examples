import assert from "node:assert/strict";
import test from "node:test";
import { resumeExport } from "./poll.mjs";

const key = "november";
const month = "2026-11";
const receipt = {
  status: "succeeded", month, rows: 100_000, bytes: 2_377_880,
  sha256: "0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e",
};
const ready = () => Response.json(receipt);
const pending = () => Response.json({ status: "pending", month });
const busy = (retryAfter) => new Response("Service Unavailable", {
  status: 503, headers: retryAfter === undefined ? {} : { "Retry-After": retryAfter },
});

// Serve the replies in order, record each delay and check every request.
async function resume(replies, options = {}) {
  const calls = [];
  const delays = [];
  const result = await resumeExport({
    key, month,
    fetch: async (...call) => {
      calls.push(call);
      const reply = replies[calls.length - 1];
      if (reply instanceof Error) throw reply;
      return reply;
    },
    sleep: async (ms) => { delays.push(ms); },
    ...options,
  });
  assert.equal(calls.length, replies.length);
  for (const [path, { signal, ...init }] of calls) {
    assert.equal(path, "/exports/november");
    assert(signal instanceof AbortSignal);
    assert.deepEqual(init, {
      method: "GET", credentials: "same-origin", redirect: "error", cache: "no-store",
    });
  }
  return { result, delays };
}

// Like real fetch, a stalled request settles only when its signal aborts.
const stalledFetch = (path, { signal }) => new Promise((resolve, reject) => {
  signal.addEventListener("abort", () => reject(signal.reason), { once: true });
});

test("a finished export is ready after a reload with only its key and month", async () => {
  const { result, delays } = await resume([ready()]);
  assert.deepEqual(result, { ...receipt, status: "ready", href: "/exports/november/file" });
  assert.deepEqual(delays, []);
});

test("503 waits for Retry-After and never polls faster than usual", async () => {
  const { result, delays } = await resume([busy("7"), busy("1"), busy(), pending(), ready()]);
  assert.equal(result.status, "ready");
  assert.deepEqual(delays, [7_000, 2_000, 2_000, 2_000]);
});

test("503 accepts an HTTP date", async () => {
  const { result, delays } = await resume([busy(new Date(Date.now() + 20_000).toUTCString()), ready()]);
  assert.equal(result.status, "ready");
  assert(delays[0] > 10_000 && delays[0] <= 20_000, `Waited ${delays[0]} ms`);
});

test("a Retry-After beyond the budget goes back to the caller", async () => {
  const { result, delays } = await resume([busy("3600")]);
  assert.deepEqual(result, { status: "pending", reason: "server-busy", retryAfterMs: 3_600_000 });
  assert.deepEqual(delays, []);
});

test("polling stops with a reason when the poll limit is reached", async () => {
  const { result, delays } = await resume([pending(), pending(), pending()], { maxPolls: 3 });
  assert.deepEqual(result, { status: "pending", reason: "budget-elapsed" });
  assert.equal(delays.length, 2);
});

test("the time budget ends a stalled request", { timeout: 5_000 }, async (t) => {
  // Node doesn't stay alive for AbortSignal.timeout alone.
  const keepAlive = setTimeout(() => {}, 5_000);
  t.after(() => clearTimeout(keepAlive));
  const result = await resumeExport({ key, month, fetch: stalledFetch, budgetMs: 20 });
  assert.deepEqual(result, { status: "pending", reason: "budget-elapsed" });
});

test("auth failures, other statuses and rejected redirects are terminal", async () => {
  for (const [status, reason] of [[401, "auth"], [403, "auth"], [400, "unexpected-status"], [500, "unexpected-status"]]) {
    const { result } = await resume([new Response(null, { status })]);
    assert.deepEqual(result, { status: "failed", reason, httpStatus: status });
  }
  const { result } = await resume([new TypeError("Failed to fetch")]);
  assert.deepEqual(result, { status: "failed", reason: "network-or-redirect" });
});

test("404 reports missing without another request", async () => {
  const { result } = await resume([new Response("Not Found", { status: 404 })]);
  assert.deepEqual(result, { status: "missing" });
});

test("another month is terminal whether pending or finished", async () => {
  for (const status of ["pending", "succeeded"]) {
    const { result } = await resume([Response.json({ ...receipt, status, month: "2026-12" })]);
    assert.deepEqual(result, { status: "failed", reason: "month-mismatch" });
  }
});

test("a malformed receipt never becomes a download link", async () => {
  const bodies = [
    "<!doctype html><title>Sign in</title>", "null", "{}",
    ...[
      { status: "done" }, { month: undefined }, { rows: -1 }, { rows: "100000" },
      { bytes: 0 }, { bytes: 1.5 }, { sha256: null }, { sha256: "abc" },
    ].map((change) => JSON.stringify({ ...receipt, ...change })),
  ];
  for (const body of bodies) {
    const { result } = await resume([new Response(body)]);
    assert.deepEqual(result, { status: "failed", reason: "malformed-response" }, body);
  }
});

test("invalid input sends no request", async () => {
  for (const input of [{ key: "../admin" }, { key: "" }, { key: undefined }, { month: "2026-13" }]) {
    const { result } = await resume([], input);
    assert.deepEqual(result, { status: "failed", reason: "invalid-input" });
  }
});

test("cancellation interrupts a delay", { timeout: 5_000 }, async () => {
  const controller = new AbortController();
  const reason = new Error("Left the page");
  let calls = 0;
  // This uses the real 30-second wait. The test times out if abort doesn't end it.
  await assert.rejects(resumeExport({
    key, month, signal: controller.signal,
    fetch: async () => {
      calls++;
      setTimeout(() => controller.abort(reason), 20);
      return busy("30");
    },
  }), (error) => error === reason);
  assert.equal(calls, 1);
});

test("cancellation interrupts a request and prevents a new one", { timeout: 5_000 }, async () => {
  const controller = new AbortController();
  const reason = new Error("Left the page");
  let calls = 0;
  const options = {
    key, month, signal: controller.signal,
    fetch: (...call) => {
      calls++;
      setTimeout(() => controller.abort(reason), 20);
      return stalledFetch(...call);
    },
  };
  await assert.rejects(resumeExport(options), (error) => error === reason);
  await assert.rejects(resumeExport(options), (error) => error === reason);
  assert.equal(calls, 1);
});

test("invalid budgets never start a request", async () => {
  for (const options of [
    { maxPolls: 0 }, { maxPolls: Infinity }, { maxPolls: 1.1 },
    { budgetMs: 0 }, { budgetMs: NaN }, { budgetMs: 2 ** 31 }, { budgetMs: "30" },
  ]) {
    const { result } = await resume([], options);
    assert.deepEqual(result, { status: "failed", reason: "invalid-input" });
  }
});

test("a late wake-up never starts another read", async (t) => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const controller = new AbortController();
  const { result } = await resume([pending()], {
    signal: controller.signal, budgetMs: 3_000,
    sleep: async (ms, signal) => {
      assert.equal(ms, 2_000);
      assert.notEqual(signal, controller.signal);
      now = 3_500;
    },
  });
  assert.deepEqual(result, { status: "pending", reason: "budget-elapsed" });
});

test("unused error bodies are cancelled before retrying", async () => {
  const cancelled = [];
  const reply = (status) => new Response(new ReadableStream({
    cancel() { cancelled.push(status); },
  }), { status });
  const { result } = await resume([reply(503), reply(403)]);
  assert.deepEqual(cancelled, [503, 403]);
  assert.deepEqual(result, { status: "failed", reason: "auth", httpStatus: 403 });
});
