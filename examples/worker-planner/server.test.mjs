// Build dist/server.mjs first, then run node --test server.test.mjs
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";

const name = "compare_worker_counts";
const placementName = "choose_worker_placement";
const uri = "ui://primitive-worker-planner/comparison.html";
const server = join(import.meta.dirname, "dist/server.mjs");
const uiSupport = { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: [RESOURCE_MIME_TYPE] } } };

// Expected rows are [late, maxWaitMs, maxTotalMs, lastFinishMs] for 1, 2, ... workers, worked out by hand.
const sample = {
  input: { source: "example", deadlineMs: 60_000, maxWorkers: 4 },
  summary: { count: 6, lateEvenWithoutWaiting: 0, firstOnTimeSlots: 3 },
  rows: [[5, 105_000, 120_000, 130_000], [1, 47_000, 62_000, 72_000], [0, 20_000, 45_000, 45_000], [0, 8_000, 45_000, 45_000]],
};
const job = { arrivalMs: 0, runMs: 1_000 };
const burst = { // With 2 workers, the last jobs finish exactly on the deadline.
  input: { source: "timings", deadlineMs: 2_000, maxWorkers: 4, jobs: [job, job, job, job] },
  summary: { count: 4, lateEvenWithoutWaiting: 0, firstOnTimeSlots: 2 },
  rows: [[2, 3_000, 4_000, 4_000], [0, 1_000, 2_000, 2_000], [0, 1_000, 2_000, 2_000], [0, 0, 1_000, 1_000]],
};
const impossible = { // The first job alone exceeds the deadline.
  input: { source: "timings", deadlineMs: 4_000, maxWorkers: 2, jobs: [{ arrivalMs: 0, runMs: 5_000 }, { arrivalMs: 0, runMs: 1_237 }] },
  summary: { count: 2, lateEvenWithoutWaiting: 1, firstOnTimeSlots: null },
  rows: [[2, 5_000, 6_237, 6_237], [1, 0, 5_000, 5_000]],
};

async function session(capabilities, use) {
  const client = new Client(
    { name: "worker-planner-test", version: "1.0.0" },
    { capabilities, versionNegotiation: { mode: { pin: "2026-07-28" } } },
  );
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [server], cwd: tmpdir() }));
    await use(client);
  } finally {
    await client.close();
  }
}

async function expectPlan(client, { input, summary, rows }) {
  const result = await client.callTool({ name, arguments: input });
  assert.ok(!result.isError);
  assert.deepEqual(result.content.map(item => item.type), ["text"]);
  const { text } = result.content[0];
  assert.ok(text.trim());
  assert.doesNotMatch(text, /arrivalMs|runMs/);

  // Exact keys, so raw jobs or a schedule cannot slip in.
  const { comparisons, ...rest } = result.structuredContent;
  const { source, deadlineMs, maxWorkers } = input;
  assert.deepEqual(rest, { source, deadlineMs, maxWorkers, ...summary });
  const exact = comparisons.map(({ p95WaitMs, p95TotalMs, ...row }) => {
    for (const [p95, max] of [[p95WaitMs, row.maxWaitMs], [p95TotalMs, row.maxTotalMs]]) {
      assert.ok(Number.isSafeInteger(p95) && p95 >= 0 && p95 <= max);
    }
    return row;
  });
  assert.deepEqual(exact, rows.map(([late, maxWaitMs, maxTotalMs, lastFinishMs], i) =>
    ({ slots: i + 1, late, maxWaitMs, maxTotalMs, lastFinishMs })));
  return text;
}

async function expectRefused(client, input, tool = name) {
  const result = await client.callTool({ name: tool, arguments: input });
  const label = JSON.stringify(input).slice(0, 120);
  assert.equal(result.isError, true, label);
  assert.equal(result.structuredContent, undefined, label);
}

test("a UI client gets both tools, one offline view and independent results", { timeout: 30_000 }, () =>
  session(uiSupport, async client => {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(tool => tool.name), [name, placementName]);
    const { annotations, outputSchema, _meta } = tools[0];
    assert.equal(_meta?.ui?.resourceUri, uri);
    assert.equal(outputSchema?.additionalProperties, false);
    const { readOnlyHint, idempotentHint, destructiveHint, openWorldHint } = annotations;
    assert.deepEqual([readOnlyHint, idempotentHint, destructiveHint, openWorldHint], [true, true, false, false]);

    const { resources } = await client.listResources();
    assert.deepEqual(resources.map(resource => resource.uri), [uri]);
    const { contents } = await client.readResource({ uri });
    assert.equal(contents.length, 1);
    assert.equal(contents[0].uri, uri);
    assert.equal(contents[0].mimeType, RESOURCE_MIME_TYPE);
    assert.deepEqual(contents[0]._meta?.ui?.csp?.connectDomains, []);
    assert.deepEqual(contents[0]._meta?.ui?.csp?.resourceDomains, []);
    assert.match(contents[0].text, /<html/i);

    const first = await expectPlan(client, sample);
    const second = await expectPlan(client, burst);
    const third = await expectPlan(client, impossible);
    assert.equal(new Set([first, second, third]).size, 3);
    assert.doesNotMatch(third, /1[,.]?237/); // This run time is in no aggregate.

    const { input } = burst;
    for (const change of [
      { source: "example" }, { source: "file" }, { jobs: undefined }, { jobs: [] }, { jobs: Array(129).fill(job) },
      { jobs: [{ ...job, arrivalMs: 1 }, job] }, { jobs: [{ ...job, runMs: 0 }] }, { jobs: [{ ...job, id: "a" }] },
      { deadlineMs: 0 }, { deadlineMs: 1.5 }, { deadlineMs: "2000" }, { deadlineMs: 86_400_001 },
      { maxWorkers: 0 }, { maxWorkers: 65 }, { price: 1 },
    ]) await expectRefused(client, { ...input, ...change });

    // Neither other plans nor refused calls change a later answer.
    assert.equal(await expectPlan(client, sample), first);
  }));

test("a client without UI support gets the same plan as text and data", { timeout: 30_000 }, () =>
  session({}, async client => {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(tool => tool.name), [name, placementName]);
    await expectRefused(client, {});
    await expectPlan(client, impossible);
    await expectPlan(client, sample);
  }));

const facts = {
  mayRunInRequest: false, existingQueueMeetsDeadline: false, mayRunInBrowser: false, sharedPrivateDisk: false,
  calculation: "standalone_typescript", jobSize: "small", data: "non_sensitive",
};
const notHosted = { calculation: "other", jobSize: "unknown", data: "sensitive" };
const placements = [ // Changes to facts, then the expected path. Several true facts check the order.
  [{ existingQueueMeetsDeadline: true, mayRunInRequest: true, mayRunInBrowser: true, sharedPrivateDisk: true }, "existing_queue"],
  [{ mayRunInRequest: true, mayRunInBrowser: true, sharedPrivateDisk: true }, "inline"],
  [{ mayRunInBrowser: true, sharedPrivateDisk: true }, "browser"],
  [{ sharedPrivateDisk: true }, "local_worker"],
  [{}, "compare_hosted"],
  [{ ...notHosted, existingQueueMeetsDeadline: true }, "existing_queue"],
  [{ ...notHosted, mayRunInRequest: true }, "inline"],
  [{ ...notHosted, mayRunInBrowser: true }, "browser"],
  [{ ...notHosted, sharedPrivateDisk: true }, "local_worker"],
  ...[{ calculation: "other" }, { jobSize: "large" }, { jobSize: "unknown" }, { data: "sensitive" }, { data: "unknown" }]
    .map(change => [change, "database_queue"]),
];

async function expectPlacement(client, input, path) {
  const { isError, content, structuredContent } = await client.callTool({ name: placementName, arguments: input });
  const label = JSON.stringify(input);
  assert.ok(!isError, label);
  assert.deepEqual(content.map(item => item.type), ["text"]);
  const { text } = content[0];
  const { reason, nextCheck, guide } = structuredContent;
  assert.deepEqual(structuredContent, { path, reason, nextCheck, guide }, label);
  for (const value of [reason, nextCheck, guide]) assert.ok(value.trim() && text.includes(value), label);
  assert.match(guide, /^https:\/\/github\.com\/primitivesystemsdev\/examples\/blob\/main\/docs\/first-worker\.md#[a-z0-9-]+$/);
  assert.match(text, /\n/);
  // "inline" and "browser" are also ordinary words, so check only the unmistakable path names.
  assert.doesNotMatch(text, /existing_queue|local_worker|database_queue|compare_hosted/);
  return { content, structuredContent };
}

test("placement uses only declared facts and is identical with and without UI support", { timeout: 60_000 }, async () => {
  const seen = [];
  for (const capabilities of [uiSupport, {}]) {
    await session(capabilities, async client => {
      const { tools } = await client.listTools();
      const tool = tools.find(tool => tool.name === placementName);
      assert.deepEqual(tool.annotations,
        { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
      assert.doesNotMatch(JSON.stringify(tool._meta ?? {}), /ui/); // No view is attached.
      assert.equal(tool.inputSchema.additionalProperties, false);
      assert.deepEqual(tool.inputSchema.required.toSorted(), Object.keys(facts).toSorted());
      const disk = tool.inputSchema.properties.sharedPrivateDisk.description;
      assert.match(disk, /private directory/);
      assert.match(disk, /both write/);
      assert.match(disk, /persistent local disk/);
      assert.equal(tool.outputSchema?.additionalProperties, false);

      const answers = [];
      for (const [change, path] of placements) {
        answers.push(await expectPlacement(client, { ...facts, ...change }, path));
      }

      const changes = Object.entries(facts).flatMap(([key, value]) =>
        [undefined, null, typeof value === "boolean" ? String(value) : true].map(bad => ({ [key]: bad })));
      for (const change of [
        ...changes, { calculation: "unknown" }, { jobSize: "medium" }, { data: "public" }, { note: "text" },
      ]) await expectRefused(client, { ...facts, ...change }, placementName);

      // Refused calls do not change a later answer.
      assert.deepEqual(await expectPlacement(client, { ...facts, ...placements[0][0] }, placements[0][1]), answers[0]);
      seen.push({ tool, answers });
    });
  }
  assert.deepEqual(seen[0], seen[1]);
});
