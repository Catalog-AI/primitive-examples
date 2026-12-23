import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { Jobs } from "@primitivesystemsdev/sdk";
import job, { assign } from "./jobs/vitest-shards.ts";
import manifest from "./jobs/vitest-shards.json" with { type: "json" };
import { demo, finish, load, prepare, summarize } from "./plan.mjs";
import { step } from "./hosted.mjs";

const run = (input) => job.run(job.input.parse(input), { signal: new AbortController().signal });
const fixed = { samples: [[100, 100], [80, 80], [30, 30], [10, 10]], maxShards: 3, trials: 100 };
const json = (path) => JSON.parse(readFileSync(path, "utf8"));

test("whole files, stable ties, exact percentiles and the smallest fitting count", async () => {
  for (const k of ["name", "timeoutSeconds", "maxAttempts"]) assert.equal(job[k], manifest[k]);
  assert.deepEqual(assign(fixed.samples, 2), [0, 1, 1, 0]);
  assert.deepEqual(assign([[9, 1], [5, 5], [2, 2]], 2), [0, 1, 0]);
  const output = await run(fixed);
  assert.deepEqual(output.candidates, [220, 110, 100].map((ms, i) => ({ shards: i + 1, p50Ms: ms, p95Ms: ms })));
  const choose = (targetMs) => summarize({ input: fixed, targetMs }, output).selected;
  assert.equal(choose(220), 1);
  assert.equal(choose(110), 2);
  assert.equal(choose(109), 3);
  assert.equal(choose(99), null);
});

test("the 200-file demo needs 13 shards for a 7 second budget", async () => {
  const { selected, targetMs, candidates } = await demo();
  assert.equal(selected, 13);
  assert.ok(candidates[11].p95Ms > targetMs);
  assert.equal(candidates[12].p95Ms, 6711);
  assert.equal(candidates[12].slowestReplayMs, 6722);
});

test("paired draws are repeatable, bounded and cancellable", async () => {
  const variable = { ...fixed, samples: fixed.samples.map(([n]) => [n, 2 * n, 3 * n]), trials: 501 };
  const results = await run(variable);
  assert.deepEqual(await run(variable), results);
  assert.ok(results.candidates[0].p95Ms > results.candidates[0].p50Ms);
  await assert.rejects(job.run(variable, { signal: AbortSignal.abort() }));
  for (const invalid of [{ path: "suite" }, { trials: 100001 }, { maxShards: 5 },
    { samples: [[5, 5], [4]] }, { samples: [[1, 2], ["2", 3], [1, 2]] }]) {
    assert.throws(() => job.input.parse({ ...fixed, ...invalid }));
  }
  const samples = Array.from({ length: 2048 }, () => Array(12).fill(3600000));
  const largest = job.input.parse({ samples, maxShards: 16, trials: 100000 });
  assert.ok(Buffer.byteLength(JSON.stringify(largest)) <= 256 * 1024);
});

test("a correlated slowdown can rule out a count that passes the independent bootstrap", async () => {
  const row = [100, 1, 1, 1, 1, 1, 1, 1];
  const input = { samples: [row, row, row, row], maxShards: 4, trials: 1000 };
  const result = summarize({ input, targetMs: 250 }, await run(input));
  assert.ok(result.candidates[0].p95Ms < 250);
  assert.equal(result.candidates[0].slowestReplayMs, 400);
  assert.equal(result.selected, 2);
});

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "vitest-plan-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const files = fixed.samples.map(([ms], i) => ({
    name: resolve("test", i + ".test.ts"), status: "passed", startTime: 1, endTime: 1 + ms,
    assertionResults: [{ status: "passed", title: "stays local" }],
  }));
  const reports = ["a", "b"].map((file) => join(root, file));
  const report = (i, testResults) => writeFileSync(reports[i], JSON.stringify({ success: true, testResults }));
  report(0, files);
  report(1, [...files].reverse());
  const dir = join(root, "private");
  const setup = () => prepare(dir, 110, 3, 100, reports);
  return { dir, setup, report, files };
}

test("matching reports only, no lost or duplicated files, no plan for a missed target", async (t) => {
  const { dir, setup, report, files } = fixture(t);
  for (const bad of [files.slice(1), [...files, files[0]], [{ ...files[0], status: "failed" }],
    [{ ...files[0], name: resolve("..", "outside.ts") }], [{ ...files[0], assertionResults: [] }]]) {
    report(1, bad);
    assert.throws(setup);
    assert.ok(!existsSync(dir));
  }
  report(1, [...files].reverse());
  setup();
  assert.throws(setup);
  const request = load(dir);
  assert.deepEqual(request.input, fixed);
  const result = await run(request.input);
  const plan = join(dir, "plan.json");
  assert.equal(finish(dir, { ...request, targetMs: 99 }, result).selected, null);
  assert.ok(!existsSync(plan));
  finish(dir, request, result);
  assert.deepEqual(json(plan).shards.flat().sort(), request.files);
});

function service(t, dir) {
  const version = "ver_" + "a".repeat(32);
  const id = "run_" + "b".repeat(32);
  const me = { workspaceId: "ws_" + "1".repeat(32), projectId: "prj_" + "2".repeat(32),
    environment: "development", scopes: ["read", "run"] };
  const state = { me, version, schema: manifest.inputSchema, digest: "d".repeat(64), posts: [], calls: [], available: 500, drop: true };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(new URL(url).origin, "https://primitivesystems.dev");
    const path = init.method + " " + new URL(url).pathname;
    state.calls.push(path);
    const receipt = { id, job: job.name, versionId: version, status: "queued" };
    switch (path) {
      case "GET /v1/me": return Response.json(me);
      case "GET /v1/jobs": return Response.json({ items: [{
        name: job.name, activeVersionId: state.version,
        versions: [{ ...manifest, id: state.version, inputSchema: state.schema,
          digest: state.digest, active: true }],
      }] });
      case "POST /v1/estimates": return Response.json({
        reservedSeconds: 180, microUsdPerSecond: 100, maxCreditMicroUsd: 18000,
      });
      case "GET /v1/usage": return Response.json({ currency: "USD", microUsdPerSecond: 100,
        availableSeconds: state.available, remainingProjectSeconds: 500 });
      case "POST /v1/jobs/vitest-shards/runs": {
        const key = new Headers(init.headers).get("idempotency-key");
        assert.ok(json(join(dir, "sent.json")).sentAt);
        assert.deepEqual(JSON.parse(init.body), { input: fixed });
        state.posts.push({ key, body: init.body });
        if (state.drop) {
          state.drop = false;
          state.available = 0;
          throw new TypeError("Simulated lost reply");
        }
        return Response.json(receipt, { status: 202 });
      }
      case "GET /v1/runs/" + id:
        return Response.json({ ...receipt, ...state.run });
      default: throw Error("Unexpected transport call");
    }
  });
  const call = (action, token) => step(new Jobs({
    baseUrl: "https://primitivesystems.dev", apiKey: "synthetic-only", retries: 0,
  }), action, dir, token);
  return { state, call, version };
}

test("lost POST reply, explicit same-key recovery, scoped reads and validated result", async (t) => {
  const { dir, setup } = fixture(t);
  setup();
  const { state, call, version } = service(t, dir);
  const { approval } = await call("review");
  await assert.rejects(call("submit", "wrong"));
  state.version = "ver_" + "c".repeat(32);
  await assert.rejects(call("submit", approval));
  state.version = version;
  state.digest = "e".repeat(64);
  await assert.rejects(call("submit", approval));
  state.digest = "d".repeat(64);
  state.schema = {};
  await assert.rejects(call("submit", approval));
  state.schema = manifest.inputSchema;
  state.me.scopes = ["read", "run", "deploy"];
  await assert.rejects(call("submit", approval));
  state.me.scopes = ["read", "run"];
  assert.equal(state.posts.length, 0);
  await assert.rejects(call("submit", approval));
  await assert.rejects(call("submit", approval));
  await assert.rejects(call("read"));
  assert.equal(state.posts.length, 1);
  await call("recover", approval);
  assert.equal(state.posts.length, 2);
  assert.deepEqual(state.posts[0], state.posts[1]);
  assert.equal(state.posts[0].key, "vitest-shards/" + load(dir).key);
  await assert.rejects(call("recover", approval));
  state.calls.length = 0;
  state.me.environment = "other";
  await assert.rejects(call("read"));
  assert.deepEqual(state.calls, ["GET /v1/me"]);
  state.me.environment = "development";
  state.me.scopes = ["read"];
  assert.deepEqual(await call("read"), { status: "queued" });
  const output = await run(fixed);
  state.run = { status: "succeeded", output, versionId: "ver_" + "f".repeat(32) };
  await assert.rejects(call("read"));
  state.run = { status: "succeeded", output: structuredClone(output) };
  state.run.output.candidates[0].p95Ms = 1;
  await assert.rejects(call("read"));
  assert.ok(!existsSync(join(dir, "plan.json")));
  state.run.output = output;
  assert.equal((await call("read")).selected, 2);
  assert.deepEqual(json(join(dir, "plan.json")).shards.flat().sort(), load(dir).files);
  assert.ok(state.calls.every((path) => path.startsWith("GET ")));
});

test("decline an unaffordable run, a late replay or a changed request", async (t) => {
  const { dir, setup } = fixture(t);
  setup();
  const { state, call } = service(t, dir);
  const { approval } = await call("review");
  state.available = 0;
  await assert.rejects(call("submit", approval));
  assert.ok(!existsSync(join(dir, "sent.json")));
  state.available = 500;
  await assert.rejects(call("submit", approval));
  const path = join(dir, "sent.json");
  const sent = json(path);
  writeFileSync(path, JSON.stringify({ ...sent, sentAt: Date.now() - 3600000 }));
  await assert.rejects(call("recover", approval));
  writeFileSync(path, JSON.stringify(sent));
  writeFileSync(join(dir, "request.json"), JSON.stringify({ ...load(dir), targetMs: 99 }));
  await assert.rejects(call("recover", approval));
  assert.equal(state.posts.length, 1);
});
