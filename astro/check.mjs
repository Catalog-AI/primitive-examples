import assert from "node:assert/strict";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { fixture } from "./fixture.mjs";
import { serve } from "./serve.mjs";
import job from "./jobs/link-review.ts";
import manifest from "./jobs/link-review.json" with { type: "json" };
import { input, suggestion } from "./src/lib/notes.mjs";
import { read } from "./src/lib/report.mjs";

const signal = new AbortController().signal;
for (const field of ["name", "timeoutSeconds", "maxAttempts"]) assert.equal(job[field], manifest[field]);
const expected = { count: 6, best: { a: 2, b: 4, shared: 3 } };
assert.deepEqual(await job.run(input, { signal }), expected);
assert.throws(() => suggestion({ ...expected, best: { a: 0, b: 1, shared: 3 } }));
assert.throws(() => job.input.parse({ ...input, title: "private" }));
assert.throws(() => job.input.parse({ pages: Array(1001).fill(input.pages[0]) }));
assert.throws(() => job.input.parse({ pages: [{ links: [2], topics: [] }, input.pages[0]] }));
assert.equal((await read({ revision: "old" }, {})).state, "stale");
console.log("Job checks passed. The strongest existing link was skipped.");

async function close(server) {
  server.close();
  await once(server, "close");
}

async function exercise(limited) {
  const local = await fixture({ limited, delay: 350 });
  const app = await serve(local.jobs);
  const url = "http://127.0.0.1:" + app.address().port;
  const get = (cookie = "", path = "/") => fetch(url + path, { headers: { cookie } });
  const post = (path, cookie, origin = url) => fetch(new URL(path, url), {
    method: "POST", headers: { cookie, origin }, body: new URLSearchParams(), redirect: "manual",
  });
  try {
    const first = await get();
    const session = first.headers.get("set-cookie");
    assert.match(session, /HttpOnly/i);
    const cookie = session.split(";")[0];
    const html = await first.text();
    assert.match(html, /data-state="ready"/);
    const action = html.match(/<form[^>]*action="([^"]+)"/)[1];
    assert.equal((await post(action, cookie, "https://outside.invalid")).status, 403);
    assert.equal(local.requests.length, 0);
    const submit = async () => {
      const r = await post(action, cookie);
      assert.equal(r.status, 303, await r.text());
      assert.equal(r.headers.get("location"), "/");
    };
    const state = async (expectedState, owner = cookie) => {
      const r = await get(owner);
      assert.match(r.headers.get("cache-control"), /no-store/);
      const page = await r.text();
      assert.equal(page.match(/data-state="([^"]+)"/)?.[1], expectedState);
      assert(!page.includes(local.token) && !page.includes(local.requests[0].key));
      assert.doesNotMatch(page, /run_[a-f0-9]{32}|<script\b/);
      return page;
    };
    await submit();
    assert.equal(local.requests.length, 1);
    if (limited) {
      await state("limited");
      await submit();
      assert.equal(local.requests.length, 1);
      console.log("HTTP 429 stopped the session. No second submission.");
      return;
    }
    await state("uncertain");
    assert.match(await (await get(cookie, "/notes")).text(), /Packing for dawn/);
    await state("uncertain");
    await state("ready", "");
    assert.equal(local.requests.length, 1);
    await submit();
    assert.equal(local.requests.length, 2);
    assert.deepEqual(local.requests[0], local.requests[1]);
    assert.deepEqual(JSON.parse(local.requests[0].body), { input });
    assert.equal(local.runs.size, 1);
    await sleep(400);
    const done = await state("done");
    assert.match(done, /Night portraits ↔ A steady portrait/);
    await state("ready", "");
    await submit();
    assert.equal(local.requests.length, 2);
    const { run } = [...local.runs.values()][0];
    run.output = { count: 6, best: { a: 0, b: 1, shared: 3 } };
    await state("review");
    run.output = expected;
    run.versionId = "ver_" + "c".repeat(32);
    await state("review");
    console.log("Two identical POSTs, one run. Recovered after navigation. Other session isolated.");
  } finally {
    await close(app);
    await close(local.server);
  }
}
await exercise(false);
await exercise(true);

// Exercise the optional SDK configuration without a network transport or real credentials.
const { hosted } = await import("./service.mjs");
const { mock } = await import("node:test");
const workspaceId = "ws_" + "1".repeat(32);
const projectId = "prj_" + "2".repeat(32);
const version = "ver_" + "3".repeat(32);
const credentials = { workspaceId, projectId, version, apiKey: "synthetic" };
// Rebuild this single-file job with the 0.2.0 preview settings. A stale pin must fail.
const { build } = await import("esbuild");
const { hash } = await import("node:crypto");
const bundle = await build({
  entryPoints: ["jobs/link-review.ts"], platform: "node", target: "node24",
  bundle: true, minify: true, write: false, format: "esm", tsconfigRaw: {}, legalComments: "none",
});
// JSON object order can change when the service reads the schema from storage.
const { properties, ...schema } = manifest.inputSchema;
const reviewed = {
  id: version, name: job.name, active: true, createdAt: "2026-01-15T12:00:00.000Z",
  digest: hash("sha256", bundle.outputFiles[0].contents),
  timeoutSeconds: job.timeoutSeconds, maxAttempts: job.maxAttempts,
  inputSchema: { properties, ...schema },
};
let current = reviewed;
const intercept = mock.method(globalThis, "fetch", async (url, init) => {
  assert.equal(init.method, "GET");
  assert.equal(init.headers.authorization, "Bearer synthetic");
  if (url === "https://primitivesystems.dev/v1/me") return Response.json({
    workspaceId, projectId, scopes: ["run", "read"], environment: "development",
  });
  assert.equal(url, "https://primitivesystems.dev/v1/jobs");
  return Response.json({ items: [{
    name: job.name, activeVersionId: version, versions: [current],
  }] });
});
try {
  assert.equal((await hosted(credentials)).target, projectId + "/" + version);
  await assert.rejects(hosted({ ...credentials, projectId: "prj_" + "4".repeat(32) }), /project/);
  await assert.rejects(hosted({ ...credentials, version: "ver_" + "5".repeat(32) }), /active job/);
  const changed = structuredClone(reviewed.inputSchema);
  changed.properties.pages.items.properties.links.maxItems++;
  for (const [override, reason] of [
    [{ active: false }, /active job/], [{ name: "other" }, /active job/],
    [{ timeoutSeconds: 121 }, /settings/], [{ maxAttempts: 1 }, /settings/],
    [{ digest: "f".repeat(64) }, /digest/], [{ digest: undefined }, /digest/],
    [{ inputSchema: changed }, /schema/], [{ inputSchema: undefined }, /schema/],
  ]) {
    current = { ...reviewed, ...override };
    await assert.rejects(hosted(credentials), reason);
  }
  assert.ok(intercept.mock.calls.every(({ arguments: [, init] }) => init.method === "GET"));
  console.log("Hosted version, digest and schema checked with in-memory reads only.");
} finally {
  intercept.mock.restore();
}
