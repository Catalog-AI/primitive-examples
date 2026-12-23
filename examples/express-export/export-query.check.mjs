import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { environmentManager, MutationObserver, QueryClient, QueryObserver } from "@tanstack/react-query";
import { LostReply, saveExport, watchExport } from "./export-query.ts";

const report = { scope: "one", key: "november", month: "2026-11" };
const spec = JSON.parse(readFileSync(new URL("./openapi.json", import.meta.url), "utf8"));
const route = spec.paths["/exports/{key}"];
const sample = route.get.responses[200].content["application/json"].examples;
const pending = sample.pending.value;
const done = sample.succeeded.value;
const busy = seconds => new Response(null, { status: 503, headers: { "Retry-After": String(seconds) } });
const flush = () => new Promise(resolve => setImmediate(resolve));

function clientFor(t, respond) {
  // Enable QueryObserver's client timers in this Node test. No browser or server.
  const server = environmentManager.isServer();
  environmentManager.setIsServer(() => false);
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now: 1_000 });
  const client = new QueryClient({ defaultOptions: { queries: { placeholderData: old => old } } });
  t.after(() => { client.clear(); environmentManager.setIsServer(() => server); });
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push([url, init.method]);
    return respond(init, calls.length);
  });
  function open() {
    const observer = new QueryObserver(client, watchExport(report));
    t.after(observer.subscribe(() => {}));
    return observer;
  }
  return { client, calls, open, tick: async ms => { t.mock.timers.tick(ms); await flush(); } };
}

test("a save requires the expected receipt and Location", async t => {
  const { client, calls } = clientFor(t, ({ body }, n) => {
    assert.deepEqual(JSON.parse(body), route.put.requestBody.content["application/json"].example);
    const headers = { Location: n === 3 ? "/exports/another" : "/exports/november" };
    if (n === 4) return new Response("{", { status: 202, headers });
    return Response.json(n === 1 ? pending : done, { status: n === 1 ? 202 : 200, headers });
  });
  const save = new MutationObserver(client, saveExport(report));
  await save.mutate();
  assert.ok(save.getCurrentResult().isSuccess);
  await save.mutate();
  assert.ok(save.getCurrentResult().isSuccess);
  await assert.rejects(save.mutate(), /not confirmed/);
  await assert.rejects(save.mutate(), LostReply);
  assert.deepEqual(calls, Array(4).fill(["/exports/november", "PUT"]));
});

test("a lost reply leaves one PUT, then an explicit check follows pending and Retry-After", async t => {
  const { client, calls, open, tick } = clientFor(t, (_, n) => {
    if (n === 1) throw new TypeError("lost");
    return n === 2 ? Response.json(pending) : n === 3 ? busy(7) : Response.json(done);
  });
  const save = new MutationObserver(client, saveExport(report));
  await assert.rejects(save.mutate(), LostReply);
  await tick(5_000);
  assert.deepEqual(calls, [["/exports/november", "PUT"]]);
  const view = open();
  await flush();
  await tick(2_000);
  await tick(6_999);
  assert.equal(calls.length, 3);
  await tick(1);
  assert.equal(view.getCurrentResult().data.href, "/exports/november/file");
  await tick(60_000);
  assert.deepEqual(calls.slice(1), Array(3).fill(["/exports/november", "GET"]));
});

test("a conflict never opens an old result and a different session starts empty", async t => {
  const { client, calls, open, tick } = clientFor(t, ({ method }, n) => {
    if (method === "PUT") return new Response(null, { status: 409 });
    return n === 1 ? Response.json(done) : new Response(null, { status: 404 });
  });
  const view = open();
  await flush();
  assert.equal(view.getCurrentResult().data.status, "ready");
  const save = new MutationObserver(client, saveExport({ ...report, month: "2026-12" }));
  await assert.rejects(save.mutate(), /409/);
  await tick(10_000);
  assert.equal(save.getCurrentResult().isSuccess, false);
  assert.equal(calls.length, 2);
  view.setOptions(watchExport({ ...report, scope: "two" }));
  assert.equal(view.getCurrentResult().data, undefined);
  await flush();
  assert.equal(view.getCurrentResult().data.status, "missing");
  await tick(10_000);
  assert.equal(calls.length, 3);
});

test("an old session's late GET cannot publish a link", async t => {
  const late = Promise.withResolvers();
  let signal;
  const { open } = clientFor(t, (init, n) => {
    if (n > 1) return Response.json({ ...done, month: "2026-12" });
    signal = init.signal;
    return late.promise;
  });
  const view = open();
  view.setOptions(watchExport({ ...report, scope: "two" }));
  assert.ok(signal.aborted);
  late.resolve(Response.json(done));
  await flush();
  assert.deepEqual(view.getCurrentResult().data, { status: "failed", reason: "month-mismatch" });
});

test("limit a view to 30 reads and stop when the next wait cannot fit", async t => {
  const { open, calls, tick } = clientFor(t, (_, n) => n <= 30 ? Response.json(pending) : busy(120));
  const view = open();
  await flush();
  for (let i = 0; i < 30; i++) await tick(2_000);
  assert.equal(view.getCurrentResult().data.status, "paused");
  assert.equal(calls.length, 30);
  view.setOptions(watchExport(report));
  await flush();
  assert.deepEqual(view.getCurrentResult().data, { status: "paused", retryAfterMs: 120_000 });
  await tick(120_000);
  assert.equal(calls.length, 31);
});
