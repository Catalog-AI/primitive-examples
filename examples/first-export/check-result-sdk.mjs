// Optional integration test with @primitivesystemsdev/sdk 0.2.0. All HTTP stays in memory.
import assert from "node:assert/strict";
import { buffer } from "node:stream/consumers";
import test from "node:test";
import { Jobs } from "@primitivesystemsdev/sdk";
import { checkResult } from "./check-result.mjs";
import job from "./jobs/csv-export.ts";

test("the SDK reads only the selected export, after completion and a matching month", async (t) => {
  const expected = {
    workspaceId: "ws_" + "a".repeat(32), projectId: "prj_" + "b".repeat(32),
    versionId: "ver_" + "c".repeat(32), runId: "run_" + "d".repeat(32),
  };
  const origin = "https://primitivesystems.dev";
  const sha256 = "0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e";
  const file = { id: "art_" + "f".repeat(32), size: 2377880, digest: sha256 };
  let csv;
  const output = await job.run({ month: "2026-11" }, {
    signal: new AbortController().signal,
    artifacts: { async put(name, body, contentType) {
      csv = await buffer(body);
      return Object.assign(file, { name, contentType });
    } },
  });
  const run = {
    id: expected.runId, versionId: expected.versionId, job: job.name, status: "retry_wait",
    finishedAt: null, output: null, artifacts: [],
  };
  const reads = [];
  t.mock.method(globalThis, "fetch", async (url, { method }) => {
    reads.push([method, url]);
    if (url === origin + "/v1/me") return Response.json({
      projectId: expected.projectId, workspaceId: expected.workspaceId, environment: "development", scopes: ["read"],
    });
    if (url === origin + "/v1/runs/" + run.id) return Response.json(run);
    if (url === origin + "/v1/artifacts/" + file.id + "/download") return new Response(csv);
    throw Error("Unexpected request");
  });
  const jobs = new Jobs({ apiKey: "synthetic", baseUrl: origin, retries: 0 });
  const read = (month) => checkResult(jobs, expected, month);
  assert.deepEqual(await read("2026-11"), { status: "retry_wait" });
  run.status = "succeeded";
  run.finishedAt = "2026-11-30T12:00:00Z";
  run.output = output;
  run.artifacts = [{ ...file, id: "art_" + "e".repeat(32), name: "other.csv" }, file];
  await assert.rejects(read("2026-12"), /does not match/);
  assert.deepEqual(await read("2026-11"), { status: "succeeded", rows: 100000, bytes: file.size, sha256 });
  const pair = [["GET", origin + "/v1/me"], ["GET", origin + "/v1/runs/" + run.id]];
  assert.deepEqual(reads, [...pair, ...pair, ...pair, ["GET", origin + "/v1/artifacts/" + file.id + "/download"]]);
});
