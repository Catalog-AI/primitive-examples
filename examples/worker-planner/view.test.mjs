import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { plan } from "./plan.mjs";
import { readPlan } from "./schemas.mjs";

const sample = plan({ source: "example", deadlineMs: 60_000, maxWorkers: 4 });

test("only a complete comparison reaches the chart", () => {
  const impossible = plan({ source: "example", deadlineMs: 44_999, maxWorkers: 64 });
  const single = plan({ source: "timings", deadlineMs: 1, maxWorkers: 1, jobs: [{ arrivalMs: 0, runMs: 1 }] });
  for (const data of [single, sample, impossible]) assert.deepEqual(readPlan(data), data);

  const { comparisons } = sample;
  for (const bad of [
    {}, null, undefined, { ...sample, count: 0 }, { ...sample, maxWorkers: 1 },
    { ...sample, firstOnTimeSlots: null }, { ...sample, firstOnTimeSlots: 4 },
    { ...sample, lateEvenWithoutWaiting: 1 }, { ...sample, comparisons: comparisons.slice(1) },
    { ...sample, comparisons: comparisons.toReversed() }, { ...sample, jobs: [] },
  ]) assert.equal(readPlan(bad), null);
  for (const patch of [
    { late: 0 }, { late: 7 }, { maxWaitMs: -1 }, { p95TotalMs: 0 },
    { p95WaitMs: Infinity }, { lastFinishMs: 1 }, { schedule: [] }, { maxTotalMs: 60_000 },
  ]) {
    const changed = comparisons.with(0, { ...comparisons[0], ...patch });
    assert.equal(readPlan({ ...sample, comparisons: changed }), null);
  }
});

test("the embedded view permits only the bundled script and styles", async () => {
  const page = await readFile(new URL("./dist/comparison.html", import.meta.url), "utf8");
  const policy = page.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(policy, /^default-src 'none'; base-uri 'none'; form-action 'none';/);
  for (const tag of ["style", "script"]) {
    const blocks = [...page.matchAll(new RegExp(`<${tag}>(.*?)</${tag}>`, "gs"))];
    assert.equal(blocks.length, 1);
    const hash = createHash("sha256").update(blocks[0][1]).digest("base64");
    assert.ok(policy.includes(`${tag}-src 'sha256-${hash}'`));
  }
  assert.doesNotMatch(page, /console\.debug\(|<script\s+src=/);
});
