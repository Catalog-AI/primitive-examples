// Build dist/server.mjs first, then run node --test server.test.mjs
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";

const name = "compare_worker_counts";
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

async function expectRefused(client, input) {
  const result = await client.callTool({ name, arguments: input });
  const label = JSON.stringify(input).slice(0, 120);
  assert.equal(result.isError, true, label);
  assert.equal(result.structuredContent, undefined, label);
}

test("a UI client gets one tool, one offline view and independent results", { timeout: 30_000 }, () =>
  session(uiSupport, async client => {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(tool => tool.name), [name]);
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
    assert.deepEqual(tools.map(tool => tool.name), [name]);
    await expectRefused(client, {});
    await expectPlan(client, impossible);
    await expectPlan(client, sample);
  }));
