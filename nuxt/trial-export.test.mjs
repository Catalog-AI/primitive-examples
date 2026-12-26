// Offline only. No route is registered in the Nuxt app.
import assert from "node:assert/strict";
import { hash, randomUUID } from "node:crypto";
import test from "node:test";
import { Jobs } from "@primitivesystemsdev/sdk";
import {
  createApp, createRouter, defineEventHandler, getRouterParam,
  setResponseHeader, setResponseStatus, toWebHandler,
} from "h3";

const baseUrl = "https://primitivesystems.dev";
const client = apiKey => new Jobs({ baseUrl, apiKey, retries: 0 });
const csv = "id,total\n" + Array.from({ length: 200 }, (_, i) => `${i + 1},${(i + 1) * 10}\n`).join("");
const validRun = run => run?.job === "worker-crash" && /^run_[0-9a-f]{32}$/.test(run.id);

// The caller gets a public app ID. Keep the submission key and trial token server-side.
function handlers(records) {
  const app = createApp();
  const route = defineEventHandler(async event => {
    setResponseHeader(event, "Cache-Control", "private, no-store");
    function reply(code, status) {
      setResponseStatus(event, code);
      return { status };
    }
    const record = records.get(getRouterParam(event, "id"));
    if (!event.context.userId || record?.owner !== event.context.userId)
      return reply(404, "missing");

    try {
      if (event.method === "POST") {
        // Model one atomic claim in a shared store, committed before any network I/O.
        if (record.state !== "approved") return reply(409, "stop");
        record.state = "claimed";
        const trial = await client().trials.create();
        if (!/^tr_[0-9a-f]{32}$/.test(trial.id) ||
            typeof trial.token !== "string" || !/^[A-Za-z0-9_.-]{16,256}$/.test(trial.token) ||
            trial.chargeMicroUsd !== 0 || !Number.isSafeInteger(trial.remaining) || trial.remaining < 1)
          return reply(409, "stop");
        record.trial = { id: trial.id, token: trial.token };
        const receipt = await client(trial.token).runs.create("worker-crash", {
          input: { rows: 200 }, idempotencyKey: record.key,
        });
        if (!validRun(receipt)) return reply(503, "unconfirmed");
        record.runId = receipt.id;
        return reply(202, "saved");
      }

      // Each request owns a fresh trial used for exactly one submission.
      if (!record.trial) return reply(409, "stop");
      const jobs = client(record.trial.token);
      let id = record.runId;
      if (!id) {
        const trial = await jobs.trials.get(record.trial.id);
        if (trial.id !== record.trial.id || !Array.isArray(trial.runs) ||
            trial.runs.length !== 1 || !validRun(trial.runs[0])) return reply(503, "unconfirmed");
        id = trial.runs[0].id;
      }
      const run = await jobs.runs.get(id);
      if (!validRun(run) || run.id !== id || (record.runId && record.runId !== id))
        return reply(503, "unconfirmed");
      record.runId = id; // Remember the recovered ID. Future reads go straight to this run.
      if (["queued", "starting", "running", "retry_wait"].includes(run.status))
        return reply(202, "pending");
      const file = run.artifacts?.[0];
      if (run.status !== "succeeded" || run.costMicroUsd !== 0 || run.artifacts?.length !== 1 ||
          !/^art_[0-9a-f]{32}$/.test(file?.id) || file.id !== run.output?.artifactId || file.name !== "report.csv" ||
          file.contentType !== "text/csv" || file.size !== Buffer.byteLength(csv))
        return reply(409, "stop");
      const bytes = await jobs.artifacts.downloadVerified(file);
      if (!Buffer.from(bytes).equals(Buffer.from(csv))) return reply(409, "stop");
      return { status: "verified", rows: 200 };
    } catch {
      return reply(503, "unconfirmed");
    }
  });
  const path = "/api/exports/:id";
  app.use(createRouter().post(path, route).get(path, route));
  return toWebHandler(app);
}

test("recover a lost trial receipt with authenticated reads on a new app instance", async t => {
  const id = randomUUID();
  const row = { owner: "store-a", key: randomUUID(), state: "review" };
  const records = new Map([[id, row]]);
  const trial = { id: "tr_" + "1".repeat(32), token: "synthetic-only-token" };
  const run = { id: "run_" + "2".repeat(32), job: "worker-crash", status: "retry_wait" };
  const file = { id: "art_" + "3".repeat(32), name: "report.csv", contentType: "text/csv",
    size: csv.length, digest: hash("sha256", csv) };
  const calls = [];
  let runs = [run], bytes = csv;
  // Check outbound requests outside fetch. The SDK translates exceptions into transport errors.
  function transcript() {
    return calls.map(({ url, method, headers, redirect }) => {
      assert.equal(redirect, "error");
      const path = url.slice(baseUrl.length);
      assert.equal(url, baseUrl + path);
      assert.equal(headers.authorization, path === "/v1/trials" ? undefined : "Bearer " + trial.token);
      return method + " " + path;
    });
  }
  t.mock.method(globalThis, "fetch", async (url, { method, headers, body, redirect }) => {
    const path = url.slice(baseUrl.length);
    calls.push({ url, method, headers, body, redirect, saved: structuredClone(row) });
    if (path === "/v1/trials")
      return Response.json({ ...trial, remaining: 1, chargeMicroUsd: 0 }, { status: 201 });
    if (path === "/v1/jobs/worker-crash/runs") {
      throw new TypeError("Reply lost after acceptance");
    }
    if (path === "/v1/trials/" + trial.id) return Response.json({ id: trial.id, runs });
    if (path === "/v1/runs/" + run.id) return Response.json(run);
    if (path === "/v1/artifacts/" + file.id + "/download") return new Response(bytes);
    throw new TypeError("Unexpected request");
  });

  async function check(method, userId, code, expected) {
    const request = new Request("https://app.invalid/api/exports/" + id, { method });
    const response = await handlers(records)(request, { userId });
    assert.equal(response.status, code);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await response.json(), expected);
  }
  await check("POST", row.owner, 409, { status: "stop" });
  assert.deepEqual(calls, []);
  row.state = "approved"; // Simulate explicit approval for one free 200-row trial.
  await check("POST", row.owner, 503, { status: "unconfirmed" });
  await check("POST", row.owner, 409, { status: "stop" });
  await check("GET", "store-b", 404, { status: "missing" });
  await check("GET", undefined, 404, { status: "missing" });
  assert.deepEqual(transcript(), ["POST /v1/trials", "POST /v1/jobs/worker-crash/runs"]);
  assert.equal(calls[0].saved.state, "claimed");
  assert.equal(calls[0].body, "{}");
  const submit = calls[1];
  assert.deepEqual(submit.saved.trial, trial);
  assert.equal(submit.headers["idempotency-key"], calls[0].saved.key);
  assert.deepEqual(JSON.parse(submit.body), { input: { rows: 200 } });
  for (const candidates of [[], [run, run], [{ ...run, job: "different" }]]) {
    runs = candidates;
    await check("GET", row.owner, 503, { status: "unconfirmed" });
  }
  const lookup = "GET /v1/trials/" + trial.id;
  assert.deepEqual(transcript().slice(2), [lookup, lookup, lookup]);
  runs = [run];
  await check("GET", row.owner, 202, { status: "pending" });
  assert.equal(row.runId, run.id);
  Object.assign(run, { status: "succeeded", costMicroUsd: 0,
    artifacts: [file], output: { artifactId: file.id } });
  await check("GET", row.owner, 200, { status: "verified", rows: 200 });
  bytes = csv.replace("200,2000", "200,2001");
  file.digest = hash("sha256", bytes);
  await check("GET", row.owner, 409, { status: "stop" });
  const read = "GET /v1/runs/" + run.id;
  const download = "GET /v1/artifacts/" + file.id + "/download";
  assert.deepEqual(transcript().slice(5), [lookup, read, read, download, read, download]);
});
