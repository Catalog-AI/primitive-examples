import assert from "node:assert/strict";
import { PassThrough, Readable } from "node:stream";
import { test } from "node:test";
import { inspect } from "node:util";

import { choose } from "../examples/worker-planner/placement.mjs";
import { runPlacement } from "./where.mjs";

const MAX_BYTES = 4 * 1024;
const FACTS = {
  existingQueueMeetsDeadline: false,
  mayRunInRequest: false,
  mayRunInBrowser: false,
  sharedPrivateDisk: true,
  calculation: "standalone_typescript",
  jobSize: "small",
  data: "non_sensitive",
};
const JSON_FACTS = JSON.stringify(FACTS);

const USAGE = "Pipe one JSON object with no other options, or use only --demo.";
const READ = "Could not read JSON bytes from stdin. Check the source and try again.";
const TOO_LARGE = "Input exceeds 4 KiB. Provide only the placement facts.";
const SYNTAX = "Use one JSON value without a byte order mark or trailing commas.";
const DUPLICATE = "Give each field a unique name in this object.";
const INVALID_FACTS = /^Invalid input\. Provide exactly these fields: /;

const pipe = (...chunks) => Readable.from(chunks.map((chunk) => Buffer.from(chunk)));
const untouchable = new Proxy({}, {
  get() {
    throw new Error("stdin was accessed");
  },
});

async function refuses(input, message, args = []) {
  await assert.rejects(runPlacement(args, input), (error) => {
    if (typeof message === "string") assert.equal(error.message, message);
    else assert.match(error.message, message);
    assert.equal(Object.hasOwn(error, "cause"), false);
    assert.doesNotMatch(inspect(error), /private-value/);
    return true;
  });
}

test("demo returns only the placement without touching stdin", async () => {
  const result = await runPlacement(["--demo"], untouchable);
  assert.equal(result.path, "local_worker");
  assert.deepEqual(result, choose(FACTS));
});

test("reads process.stdin by default", async (t) => {
  t.mock.getter(process, "stdin", () => pipe(JSON_FACTS));
  assert.deepEqual(await runPlacement([]), choose(FACTS));
});

test("input split into single bytes matches the demo", async () => {
  const bytes = [...Buffer.from(JSON_FACTS)].map((byte) => [byte]);
  assert.deepEqual(await runPlacement([], pipe(...bytes)), await runPlacement(["--demo"], untouchable));
});

test("changing one fact changes the placement", async () => {
  const cases = [
    [{ existingQueueMeetsDeadline: true }, "existing_queue"],
    [{ mayRunInRequest: true }, "inline"],
    [{ mayRunInBrowser: true }, "browser"],
    [{ sharedPrivateDisk: false }, "compare_hosted"],
  ];
  for (const [change, path] of cases) {
    const facts = { ...FACTS, ...change };
    const result = await runPlacement([], pipe(JSON.stringify(facts)));
    assert.equal(result.path, path);
    assert.deepEqual(result, choose(facts));
  }
});

test("a stateless app can compare hosts only with a small, non-sensitive standalone job", async () => {
  const facts = { ...FACTS, sharedPrivateDisk: false };
  for (const constraint of [
    { data: "sensitive" }, { data: "unknown" }, { calculation: "other" },
    { jobSize: "unknown" }, { jobSize: "large" },
  ]) {
    const result = await runPlacement([], pipe(JSON.stringify({ ...facts, ...constraint })));
    assert.equal(result.path, "database_queue");
  }
});

test("rejects other arguments before touching stdin", async () => {
  const cases = [
    undefined, "--demo", [""], ["--DEMO"], ["--demo=true"], ["private-value"],
    ["--demo", "--demo"], ["--demo", "private-value"],
  ];
  // Pass null for undefined so the helper's default does not apply.
  for (const args of cases) await refuses(untouchable, USAGE, args ?? null);
});

test("refuses a terminal without reading it", async () => {
  let read = false;
  const terminal = {
    isTTY: true,
    [Symbol.asyncIterator]() {
      read = true;
      return pipe(JSON_FACTS)[Symbol.asyncIterator]();
    },
  };
  await refuses(terminal, "Pipe or redirect one JSON object to stdin, or use --demo.");
  assert.equal(read, false);
});

test("rejects empty input, bad JSON, a BOM and invalid UTF-8", async () => {
  await refuses(pipe(), SYNTAX);
  await refuses(pipe('{"data":"private-', 'value",}'), SYNTAX);
  await refuses(pipe(JSON_FACTS, JSON_FACTS), SYNTAX);
  await refuses(pipe(`\uFEFF${JSON_FACTS}`), SYNTAX);
  await refuses(pipe('{"data":"', [0xff], '"}'), "Save the original file as UTF-8.");
});

test("rejects duplicate names, including escaped and split ones", async () => {
  const rest = JSON_FACTS.slice(1);
  await refuses(pipe(`{"data":"private-value",${rest}`), DUPLICATE);
  await refuses(pipe('{"\\u00', `64ata":"private-value",${rest}`), DUPLICATE);
});

test("rejects anything but the exact facts", async () => {
  const { data, ...missing } = FACTS;
  const cases = [
    null,
    "private-value",
    [FACTS],
    {},
    missing,
    { ...FACTS, extra: "private-value" },
    { ...missing, "private-value": data },
    { ...FACTS, data: "private-value" },
    { ...FACTS, mayRunInRequest: "false" },
  ];
  for (const value of cases) await refuses(pipe(JSON.stringify(value)), INVALID_FACTS);
});

test("accepts exactly 4 KiB", async () => {
  assert.deepEqual(await runPlacement([], pipe(JSON_FACTS.padEnd(MAX_BYTES))), choose(FACTS));
});

test("aborts an open pipe one byte over the limit", { timeout: 5000 }, async () => {
  const input = new PassThrough();
  input.write(JSON_FACTS.padEnd(MAX_BYTES));
  input.write(" ");
  await refuses(input, TOO_LARGE);
  assert.equal(input.destroyed, true);
});

test("hides stream errors, even after valid input", async () => {
  const broken = Readable.from((async function* () {
    yield Buffer.from(JSON_FACTS);
    throw new Error("private-value", { cause: "private-value" });
  })());
  await refuses(broken, READ);
});

test("rejects a stream of decoded strings", async () => {
  await refuses(Readable.from([JSON_FACTS]), READ);
});
