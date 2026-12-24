import assert from "node:assert/strict";
import { PassThrough, Readable } from "node:stream";
import { test } from "node:test";

import { runSizing } from "./size.mjs";

const MAX_BYTES = 256 * 1024;
const TRACE = "0,45000\n0,30000\n0,18000\n5000,12000\n10000,10000\n10000,15000\n";

const pipe = (...chunks) => Readable.from(chunks.map((chunk) => Buffer.from(chunk)));
const untouchable = new Proxy({}, {
  get() {
    throw new Error("stdin was accessed");
  },
});

test("demo compares slot counts without touching stdin", async () => {
  const result = await runSizing(["45000", "3", "--demo"], untouchable);
  const { comparisons, ...summary } = result;

  assert.deepEqual(summary, {
    count: 6,
    deadlineMs: 45000,
    maxSlots: 3,
    lateEvenWithoutWaiting: 0,
    firstOnTimeSlots: 3,
  });
  assert.deepEqual(
    comparisons.map(({ slots, late, maxWaitMs, maxTotalMs, lastFinishMs }) =>
      [slots, late, maxWaitMs, maxTotalMs, lastFinishMs]),
    [
      [1, 5, 105000, 120000, 130000],
      [2, 4, 47000, 62000, 72000],
      [3, 0, 20000, 45000, 45000],
    ],
  );
  for (const comparison of comparisons) {
    assert.deepEqual(Object.keys(comparison).sort(), [
      "lastFinishMs", "late", "maxTotalMs", "maxWaitMs", "p95TotalMs", "p95WaitMs", "slots",
    ]);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
});

test("piped trace split across chunks matches the demo", async () => {
  const piped = await runSizing(["45000", "3"], pipe(TRACE.slice(0, 11), TRACE.slice(11)));
  assert.deepEqual(piped, await runSizing(["45000", "3", "--demo"], untouchable));
});

test("a run longer than the deadline leaves no on-time slot count", async () => {
  const result = await runSizing(["44999", "4"], pipe(TRACE));
  assert.equal(result.lateEvenWithoutWaiting, 1);
  assert.equal(result.firstOnTimeSlots, null);
});

test("accepts both ends of the argument ranges", async () => {
  const low = await runSizing(["1", "1"], pipe("0,1\n"));
  assert.equal(low.firstOnTimeSlots, 1);
  const high = await runSizing(["86400000", "64"], pipe("0,1\n"));
  assert.deepEqual(high.comparisons.map(({ slots }) => slots), Array.from({ length: 64 }, (_, i) => i + 1));
});

test("rejects invalid arguments before touching stdin", async () => {
  const cases = [
    [[], /^Usage:/],
    [["1000"], /^Usage:/],
    [["1000", "1", "--DEMO"], /^Usage:/],
    [["1000", "1", "--demo", "extra"], /^Usage:/],
    [["--demo", "1000", "1"], /^Usage:/],
    [["0", "1"], /^Deadline must/],
    [["01", "1"], /^Deadline must/],
    [["1e3", "1"], /^Deadline must/],
    [["1000\n", "1"], /^Deadline must/],
    [["86400001", "1"], /^Deadline must/],
    [["1000", "0"], /^Max slots must/],
    [["1000", "+1"], /^Max slots must/],
    [["1000", "65"], /^Max slots must/],
  ];
  for (const [args, message] of cases) {
    await assert.rejects(runSizing(args, untouchable), { message }, JSON.stringify(args));
  }
});

test("refuses a terminal", async () => {
  await assert.rejects(runSizing(["1000", "1"], { isTTY: true }), { message: /^Pipe or redirect/ });
});

test("passes exactly 256 KiB on to the parser", async () => {
  // 65,536 rows fill the byte limit but exceed the parser's row limit.
  const text = "0,1\n".repeat(MAX_BYTES / 4);
  await assert.rejects(runSizing(["1000", "1"], pipe(text)), (error) => {
    assert.doesNotMatch(error.message, /exceeds 256 KiB|Could not read|UTF-8|BOM/);
    return true;
  });
});

test("aborts an open pipe one byte over the limit", { timeout: 5000 }, async () => {
  const input = new PassThrough();
  input.write(Buffer.alloc(MAX_BYTES, "0"));
  input.write("0");
  await assert.rejects(runSizing(["1000", "1"], input), { message: "Trace input exceeds 256 KiB." });
  assert.equal(input.destroyed, true);
});

test("rejects invalid UTF-8 and a leading BOM", async () => {
  await assert.rejects(runSizing(["1000", "1"], pipe([0x30, 0x2c, 0xff])), {
    message: "Trace input must be valid UTF-8.",
  });
  await assert.rejects(runSizing(["1000", "1"], pipe("\uFEFF0,1\n")), {
    message: "Trace input must not start with a BOM.",
  });
});

test("errors do not expose trace data or stream details", async () => {
  await assert.rejects(runSizing(["1000", "1"], pipe("private-value,1\n")), (error) => {
    assert.doesNotMatch(error.message, /private-value/);
    return true;
  });
  const broken = new Readable({
    read() {
      this.destroy(new Error("private-value"));
    },
  });
  await assert.rejects(runSizing(["1000", "1"], broken), {
    message: "Could not read trace bytes from stdin.",
  });
});
