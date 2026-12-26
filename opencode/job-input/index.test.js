import assert from "node:assert/strict";
import { link, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import plugin from "./index.js";
import { checkJobInput, parseJobInput } from "primitive-background-job-examples/check-job-input";
import packaged from "primitive-background-job-examples/server";
import manifest from "primitive-background-job-examples/package.json" with { type: "json" };
import worker from "../../examples/first-worker-package/manifest.json" with { type: "json" };

test("the Git package exposes the same tool and includes its shared checker", () => {
  assert.equal(packaged, plugin);
  assert.deepEqual(manifest.files, [
    "opencode/job-input/index.js",
    "examples/check-job-input.mjs",
    "examples/check-job-input.d.mts",
    "examples/first-worker.mjs",
    "examples/function-worker.mjs",
    "examples/own-function/serve.mjs",
    "examples/function-client.mjs",
    "examples/function-client.d.mts",
    "examples/function-route.mjs.template",
    "examples/function-route.d.mts",
    "examples/first-job.md",
    "examples/invoice-job/route.mjs",
    "examples/invoice-job/route.d.mts",
    "examples/invoice-job/route.test.mjs.template",
    "examples/invoice-job/route.md",
    "examples/hosted-export.mjs",
    "worker-pilot/where.mjs",
    "examples/worker-planner/placement.mjs",
    "worker-pilot/size.mjs",
    "worker-pilot/replay.mjs",
    "worker-pilot/scenarios.mjs",
    "examples/bring-a-job/stage.mjs",
    "examples/bring-a-job/sample.mjs",
    "examples/bring-a-job/replay.mjs",
    "examples/bring-a-job/check-entry.mjs",
    "examples/bring-a-job/check-preview.mjs",
    "examples/bring-a-job/forecast.ts",
    "examples/bring-a-job/forecast-http.mjs.template",
    "examples/bring-a-job/forecast-sample.json",
    "examples/worker-crash.mjs",
    "examples/first-export/worker.mjs",
    "examples/first-export/worker.test.mjs",
    "examples/first-export/save-csv.mjs",
    "examples/first-export/README.md",
    "examples/first-export/verify-job.mjs",
    "examples/first-export/check-result.mjs",
    "examples/first-export/check-result-sdk.mjs",
    "examples/first-export/jobs/csv-export.ts",
    "examples/first-export/jobs/csv-export.json",
  ]);
});

test("the Git and npm packages ship the same worker runtime", () => {
  assert.equal(manifest.bin["primitive-first-worker"], worker.bin["primitive-first-worker"]);
  // The Git install adds the OpenCode plugin and the type for its input checker.
  const gitOnly = ["opencode/job-input/index.js", "examples/check-job-input.d.mts"];
  const runtime = manifest.files.filter(file => !gitOnly.includes(file));
  // Only npm exposes the forecast guide, Nuxt module and Svelte CLI add-on.
  const npmOnly = [
    "skills/primitive-local-forecast/SKILL.md",
    "examples/first-worker-package/nuxt/index.mjs",
    "examples/first-worker-package/nuxt/server.js",
    "examples/first-worker-package/nuxt/server.d.ts",
    "examples/own-function/sv/index.mjs",
    "examples/own-function/sv/files/+page.svelte",
    "examples/own-function/sv/files/+page.server.js",
    "examples/own-function/sv/files/invoice.server.js",
  ];
  assert.deepEqual(worker.files.toSorted(), [...runtime, ...npmOnly].toSorted());
});

test("the installed server can use the checked value without reopening the sample", () => {
  const bytes = Buffer.from('{"orderId":"9007199254740993"}');
  const input = parseJobInput(bytes);
  assert.deepEqual(checkJobInput(bytes), {
    ok: true, fileBytes: 30, serializedBytes: 30, remainingBytes: 262114,
  });
  bytes.fill(0);
  assert.deepEqual(input, { orderId: "9007199254740993" });
  for (const source of ['{"private":9007199254740993}', '{"private":1,"private":2}', '{"private":}']) {
    const raw = Buffer.from(source);
    const summary = checkJobInput(raw);
    assert.throws(() => parseJobInput(raw), (error) => {
      assert.deepEqual(error.cause, summary.error);
      assert.doesNotMatch(error.message + JSON.stringify(error.cause), /private|9007199254740993/);
      return true;
    });
  }
});

const sample = "primitive-input.example.json";

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "input-check-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, sample);
  const permissions = [];
  let tool;
  const ctx = {
    location: { directory },
    session: { get: async () => ({ location: { directory } }) },
    permission: { assert: async (request) => permissions.push(request) },
    tool: {
      async transform(register) {
        register({ add: (definition) => { tool = definition; } });
        return { dispose: async () => { tool = undefined; } };
      },
    },
  };
  const dispose = await plugin.setup(ctx);
  assert.equal(tool.name, "primitive_check_job_input");
  assert.deepEqual(tool.input, { type: "object", properties: {}, additionalProperties: false });
  assert.equal(permissions.length, 0);
  t.after(async () => {
    await dispose();
    assert.equal(tool, undefined);
  });
  const call = {
    sessionID: "session", agent: "build", messageID: "message", id: "call",
    signal: new AbortController().signal,
  };
  const run = async (args = {}) => (await tool.execute(args, call)).content;
  return { file, ctx, permissions, run };
}

test("checks the original bytes and never echoes keys, values or paths", async (t) => {
  const { file, permissions, run } = await fixture(t);
  for (const [source, issue] of [
    ['{"private":9007199254740993}', "number"],
    ['{"private":1,"priva\\u0074e":2}', "duplicate"],
    ['{"private":"hidden",}', "syntax"],
    [Buffer.from([255]), "encoding"],
    [Buffer.alloc(262145), "file_size"],
    ["[" + "1e20,".repeat(12500) + "0]", "serialized_size"],
  ]) {
    await writeFile(file, source);
    const content = await run();
    assert.doesNotMatch(content, /private|hidden|9007199254740993|input-check-/);
    const { error } = JSON.parse(content);
    assert.equal(error.code, issue);
    assert.ok(error.message);
    if (issue === "number") assert.deepEqual([error.line, error.column], [1, 12]);
  }
  await writeFile(file, '{"private":"9007199254740993"}');
  assert.deepEqual(JSON.parse(await run()), {
    ok: true, fileBytes: 30, serializedBytes: 30, remainingBytes: 262114,
  });
  assert.equal(permissions.length, 7);
  assert.deepEqual(permissions[0], {
    action: "read", resources: [sample], sessionID: "session", agent: "build",
    source: { type: "tool", messageID: "message", id: "call" },
  });
});

test("rejects extra input, other locations and denied reads", async (t) => {
  const { ctx, run, permissions } = await fixture(t);
  assert.match(await run({ path: "../other" }), /no arguments/);
  const get = ctx.session.get;
  ctx.session.get = async () => ({ location: { directory: "/another" } });
  assert.match(await run(), /local project/);
  assert.equal(permissions.length, 0);
  ctx.session.get = get;
  ctx.permission.assert = async () => { throw new Error("denied"); };
  await assert.rejects(run(), /denied/);
});

test("a missing file, symlink and hard link all return the same safe message", async (t) => {
  const { file, run } = await fixture(t);
  const missing = await run();
  assert.match(missing, /regular/);
  assert.doesNotMatch(missing, /input-check-/);
  const other = file + ".other";
  await writeFile(other, "{}");
  await symlink(other, file);
  assert.equal(await run(), missing);
  await rm(file);
  await link(other, file);
  assert.equal(await run(), missing);
});
