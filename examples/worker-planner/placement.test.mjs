import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { choose, describePlacement } from "./placement.mjs";

const GUIDE = "https://github.com/primitivesystemsdev/examples/blob/main/docs/first-worker.md#";
const VALUES = {
  mayRunInRequest: [true, false],
  existingQueueMeetsDeadline: [true, false],
  mayRunInBrowser: [true, false],
  sharedPrivateDisk: [true, false],
  calculation: ["standalone_typescript", "other"],
  jobSize: ["small", "large", "unknown"],
  data: ["non_sensitive", "sensitive", "unknown"],
};
// The only facts that lead to a hosted comparison.
const HOSTED = {
  mayRunInRequest: false, existingQueueMeetsDeadline: false, mayRunInBrowser: false, sharedPrivateDisk: false,
  calculation: "standalone_typescript", jobSize: "small", data: "non_sensitive",
};
const ALL = Object.entries(VALUES).reduce(
  (inputs, [key, values]) => inputs.flatMap((input) => values.map((value) => ({ ...input, [key]: value }))),
  [{}],
);
const pathFor = (changes) => choose({ ...HOSTED, ...changes }).path;

test("only one of 288 combinations suggests a hosted comparison", () => {
  assert.equal(ALL.length, 288);
  assert.deepEqual(ALL.filter((input) => choose(input).path === "compare_hosted"), [HOSTED]);
});

test("changing any one fact removes the hosted suggestion", () => {
  for (const [changes, path] of [
    [{ mayRunInRequest: true }, "inline"],
    [{ existingQueueMeetsDeadline: true }, "existing_queue"],
    [{ mayRunInBrowser: true }, "browser"],
    [{ sharedPrivateDisk: true }, "local_worker"],
    [{ calculation: "other" }, "database_queue"],
    [{ jobSize: "large" }, "database_queue"],
    [{ jobSize: "unknown" }, "database_queue"],
    [{ data: "sensitive" }, "database_queue"],
    [{ data: "unknown" }, "database_queue"],
  ]) assert.equal(pathFor(changes), path, JSON.stringify(changes));
});

test("prefer an adequate queue and avoid a second runner", () => {
  const all = { mayRunInRequest: true, existingQueueMeetsDeadline: true, mayRunInBrowser: true, sharedPrivateDisk: true };
  assert.equal(pathFor(all), "existing_queue");
  assert.equal(pathFor({ ...all, existingQueueMeetsDeadline: false }), "inline");
  assert.equal(pathFor({ mayRunInBrowser: true, sharedPrivateDisk: true }), "browser");
  assert.equal(pathFor({ mayRunInBrowser: true, calculation: "other" }), "browser");
  assert.equal(pathFor({ sharedPrivateDisk: true, data: "sensitive", jobSize: "large" }), "local_worker");
});

test("every result is safe text with a real guide heading", () => {
  const doc = readFileSync(new URL("../../docs/first-worker.md", import.meta.url), "utf8");
  const anchors = [...doc.matchAll(/^#{1,6} (.+)$/gm)].map(([, heading]) =>
    heading.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").replaceAll(" ", "-"));
  for (const input of ALL) {
    const result = choose(input);
    assert.deepEqual(Object.keys(result), ["path", "reason", "nextCheck", "guide"]);
    assert.ok(result.guide.startsWith(GUIDE) && anchors.includes(result.guide.slice(GUIDE.length)), result.guide);
    const hosted = result.path === "compare_hosted";
    assert.equal(/primitive|hosted/i.test(result.reason + result.nextCheck), hosted);
    if (result.path === "local_worker") {
      assert.match(result.reason, /private directory/);
      assert.match(result.reason, /both processes can write/);
    }
    if (hosted) {
      assert.doesNotMatch(result.reason, /no shared disk/);
      assert.match(result.reason, /needs separate approval/);
      assert.match(result.nextCheck, /limits and price/);
    }
    const text = describePlacement(result);
    for (const key of ["reason", "nextCheck", "guide"]) assert.ok(text.includes(result[key]));
    assert.doesNotMatch(text, /[<>?`]|undefined|\[object/);
  }
});

test("rejects missing, unknown and mistyped facts without echoing values", () => {
  const bad = [undefined, null, true, "private-value", [], {}, Object.create(HOSTED)];
  bad.push({ ...HOSTED, extra: "private-value" }, { ...HOSTED, [Symbol("private-value")]: true });
  bad.push(Object.defineProperty({ ...HOSTED }, "data", { enumerable: false }));
  for (const key of Object.keys(HOSTED)) {
    const { [key]: _, ...missing } = HOSTED;
    bad.push(missing, { ...missing, extra: true });
    for (const value of [undefined, null, 0, 1, "true", "private-value", [HOSTED[key]], Object(HOSTED[key])]) {
      bad.push({ ...HOSTED, [key]: value });
    }
  }
  const safeError = (error) => error instanceof TypeError && !error.message.includes("private-value");
  bad.forEach((input, i) => assert.throws(() => choose(input), safeError, `invalid case ${i}`));
});

test("rejects getters without running them", () => {
  let reads = 0;
  for (const key of Object.keys(HOSTED)) {
    const input = Object.defineProperty({ ...HOSTED }, key, { enumerable: true, get: () => { reads += 1; return HOSTED[key]; } });
    assert.throws(() => choose(input), TypeError);
  }
  assert.equal(reads, 0);
});

test("accepts frozen or null-prototype input and returns fresh values", () => {
  const input = Object.freeze(Object.assign(Object.create(null), HOSTED));
  const first = choose(input);
  const expected = { ...first };
  first.reason = "changed";
  assert.deepEqual(choose(input), expected);
});
