import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { runFreeSample } from "./hosted-export.mjs";

const trial = "tr_" + "1".repeat(32);
const run = "run_" + "2".repeat(32);
const file = "file_" + "3".repeat(32);
const csv =
  "id,total\n" + Array.from({ length: 200 }, (_, i) => i + ",100\n").join("");
const digest = createHash("sha256").update(csv).digest("hex");
const response = (value, status = 200) => Response.json(value, { status });
function service(fault) {
  const events = [];
  let last,
    deleted = false,
    polls = 0;
  return {
    events,
    wait: async () => {},
    request: async (url, { method, headers, body, redirect, credentials }) => {
      const { origin, pathname, search } = new URL(url);
      assert.equal(origin, "https://primitivesystems.dev");
      assert.equal(search, "");
      assert.equal(redirect, "error");
      assert.equal(credentials, "omit");
      assert.ok(!url.includes("sample-secret"));
      events.push(method + " " + pathname);
      if (pathname === "/v1/trials") {
        assert.equal(method, "POST");
        assert.equal(headers.Authorization, undefined);
        assert.equal(body, "{}");
        return response(
          {
            id: trial,
            remaining: 1,
            token: "sample-secret",
            chargeMicroUsd: fault === "price" ? 1 : 0,
            backend: "fixture",
          },
          201,
        );
      }
      if (
        pathname === "/v1/artifacts/" + file + "/download" &&
        !headers.Authorization
      )
        return new Response(null, { status: fault === "public" ? 200 : 401 });
      assert.equal(headers.Authorization, "Bearer sample-secret");
      if (pathname === "/v1/trials/" + trial) {
        if (method === "DELETE") {
          deleted = true;
          return response({ id: trial, status: "deleting" });
        }
        assert.ok(deleted);
        return response({}, fault === "revocation" ? 200 : 401);
      }
      assert.ok(!deleted);
      if (pathname === "/v1/jobs/worker-crash/runs") {
        assert.equal(method, "POST");
        assert.deepEqual(JSON.parse(body), { input: { rows: 200 } });
        assert.match(headers["Idempotency-Key"], /^[0-9a-f-]{36}$/);
        if (last) assert.deepEqual({ body, headers }, last);
        const id = last && fault === "replay" ? "run_" + "9".repeat(32) : run;
        last = { body, headers };
        return response(
          { id, job: "worker-crash", createdAt: "2026-12-01T00:00:00Z" },
          202,
        );
      }
      assert.equal(method, "GET");
      if (pathname === "/v1/runs/" + run) {
        if (++polls === 1) return response({ id: run, status: "retry_wait" });
        return response({
          id: run,
          status: fault === "terminal" ? "failed" : "succeeded",
          progress: 0,
          costMicroUsd: 0,
          artifacts: [
            { id: file, name: "report.csv", size: csv.length, digest },
          ],
        });
      }
      if (pathname === "/v1/runs/" + run + "/evidence")
        return response({
          runId: run,
          status: "succeeded",
          costMicroUsd: 0,
          attempts: [{ exitCode: 42 }, { exitCode: 0 }],
          verification: {
            verdict: "one_confirmed",
            observedCount: 1,
            coverage: fault === "missing" ? "partial" : "complete",
            missing: [],
          },
        });
      assert.equal(pathname, "/v1/artifacts/" + file + "/download");
      return new Response(
        fault === "corrupt" ? csv.replace("100", "101") : csv,
      );
    },
  };
}
test("one logical submission, two attempts, complete evidence and verified cleanup", async () => {
  const mock = service();
  const result = await runFreeSample(mock);
  assert.equal(result.sha256, digest);
  assert.equal(result.writes, 1);
  assert.equal(result.rows, 200);
  assert.equal(result.tokenRevoked, true);
  assert.equal(
    mock.events.filter((e) => e.startsWith("POST /v1/jobs/")).length,
    2,
  );
  for (const secret of [trial, file, run, "sample-secret"])
    assert.ok(!JSON.stringify(result).includes(secret));
});
for (const fault of [
  "price",
  "public",
  "replay",
  "missing",
  "corrupt",
  "terminal",
  "revocation",
]) {
  test("reject " + fault + " and request cleanup", async () => {
    const mock = service(fault);
    await assert.rejects(runFreeSample(mock));
    assert.equal(mock.events.at(-2), "DELETE /v1/trials/" + trial);
    assert.equal(mock.events.at(-1), "GET /v1/trials/" + trial);
    if (fault === "price") assert.equal(mock.events.length, 3);
  });
}
