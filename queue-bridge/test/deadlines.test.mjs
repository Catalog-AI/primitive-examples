import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { compare } from "../deadlines.mjs";

const source = readFileSync(
  new URL("../measurements/notice-latency.ndjson", import.meta.url),
  "utf8",
);
const rows = source
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line));
const encode = (trials) =>
  trials.map((row) => JSON.stringify(row)).join("\r\n");

test("both budgets must hold in the same burst, in any input order", () => {
  const first = compare(source, 100, 1500);
  assert.deepEqual(
    first.results.map((r) => r.metBoth),
    [0, 0, 3, 4],
  );
  assert.deepEqual(first.results[1], {
    mode: "priority",
    metBoth: 0,
    lateNotice: [5, 6, 7, 8],
    lateBatch: [7],
  });
  const second = compare(encode(rows.toReversed()), 250, 1200);
  assert.deepEqual(
    second.results.map((r) => r.metBoth),
    [0, 2, 1, 1],
  );
  assert.deepEqual(second.results[1], {
    mode: "priority",
    metBoth: 2,
    lateNotice: [6],
    lateBatch: [7],
  });
});

test("a new capture can change the ranking at the same limits", () => {
  const repeat = readFileSync(
    new URL("../measurements/notice-latency-repeat.ndjson", import.meta.url),
    "utf8",
  );
  const counts = (notice, batch) =>
    compare(repeat, notice, batch).results.map((r) => r.metBoth);
  assert.deepEqual(counts(100, 1500), [0, 0, 4, 4]);
  assert.deepEqual(counts(250, 1200), [0, 2, 2, 3]);
});

test("deadlines include the exact observed millisecond", () => {
  const first = compare(source, 14, 1227).results[2];
  assert.deepEqual(first, {
    mode: "reserved",
    metBoth: 2,
    lateNotice: [],
    lateBatch: [6, 7],
  });
  assert.equal(compare(source, 13, 1227).results[2].metBoth, 1);
  assert.equal(compare(source, 14, 1226).results[2].metBoth, 1);
});

test("a missing, duplicate, failed or malformed trial invalidates the capture", () => {
  for (const patch of [
    { match: false },
    { repeat: 2 },
    { count: 9 },
    { mode: "other" },
    { totalMs: null },
    { notices: 0 },
    { over100ms: 999 },
    { slowestNoticeMs: -1 },
  ]) {
    const bad = rows.with(0, { ...rows[0], ...patch });
    assert.throws(() => compare(encode(bad), 100, 1500), /complete/);
  }
  for (const text of [
    source + source,
    encode(rows.slice(1)),
    "{" + source,
    " ".repeat(65536) + source,
  ])
    assert.throws(() => compare(text, 100, 1500), /complete/);
});

test("CLI distinguishes the recorded file from standard input and rejects bad arguments", () => {
  const cli = fileURLToPath(new URL("../deadlines.mjs", import.meta.url));
  const run = (args, input = "") =>
    spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", input });
  const limits = ["100", "1500"];
  const fixture = JSON.parse(run(limits).stdout);
  assert.equal(fixture.source, "recorded");
  assert.deepEqual(JSON.parse(run([...limits, "--stdin"], source).stdout), {
    ...fixture,
    source: "stdin",
  });
  for (const args of [
    [],
    ["", "10"],
    ["1e2", "10"],
    ["-1", "1"],
    ["2.1", "45"],
    ["1", "9007199254740992"],
    [...limits, "--stdin"],
    [...limits, "extra"],
  ]) {
    const result = run(args);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
  }
});
