import assert from "node:assert/strict";
import { hash } from "node:crypto";
import {
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import timers from "node:timers/promises";
import { prepare, revision, withCheckout } from "./proof-app.mjs";

const name = "lib/db/queries.ts";
const base = `https://raw.githubusercontent.com/nextjs/saas-starter/${revision}/`;
const url = base + name;
const mismatch = { name: "AssertionError", actual: hash("sha256", "wrong") };
const rateLimited = { name: "AssertionError", actual: 429, expected: 200 };

// Deliberately wrong bytes let us observe the real digest check after a retry
// without embedding a copy of the upstream file in this test.
for (const [steps, expected, waits = []] of [
  [["timeout", "wrong bytes"], mismatch],
  [["body timeout", "wrong bytes"], mismatch],
  [
    ["timeout", "body timeout"],
    { message: `Timed out twice downloading ${name}` },
  ],
  [["wrong bytes"], mismatch],
  [["wrong URL"], /Unexpected source/],
  [["redirected response"], /Unexpected source/],
  [["HTTP failure"], { name: "AssertionError", actual: 503, expected: 200 }],
  [["redirect"], /unexpected redirect/],
  [["abort"], { name: "AbortError" }],
  [["429 after 0", "wrong bytes"], mismatch, [0]],
  [["429 after 60", "wrong bytes"], mismatch, [60000]],
  [["429 stalled after 7", "wrong bytes"], mismatch, [7000]],
  [["429 after 7", "429 after 7"], rateLimited, [7000]],
  [
    ["429 after 7", "HTTP failure"],
    { name: "AssertionError", actual: 503, expected: 200 },
    [7000],
  ],
  [["429 after 7", "abort"], { name: "AbortError" }, [7000]],
  [
    ["429 after 7", "timeout"],
    { message: `Timed out downloading ${name} after a 429` },
    [7000],
  ],
  [["timeout", "429 after 7"], rateLimited],
  [["429"], rateLimited],
  [["429 after 61"], rateLimited],
  [["429 after 1.5"], rateLimited],
  [["429 after Thu, 24 Dec 2026 00:00:00 GMT"], rateLimited],
  [["429 wrong URL after 7"], /Unexpected source/],
  [["429 redirected after 7"], /Unexpected source/],
]) {
  test(steps.join(" then "), async (t) => {
    const app = await mkdtemp(join(tmpdir(), "proof-app-"));
    t.after(() => rm(app, { recursive: true, force: true }));
    let controller;
    let calls = 0;
    const waited = [];
    t.mock.method(timers, "setTimeout", async (ms) => {
      assert.equal(calls, 1);
      waited.push(ms);
    });
    t.mock.method(AbortSignal, "timeout", (ms) => {
      assert.equal(ms, 20000);
      controller = new AbortController();
      return controller.signal;
    });
    t.mock.method(globalThis, "fetch", async (target, { redirect, signal }) => {
      assert.equal(target, url);
      assert.equal(redirect, "error");
      assert.equal(signal, controller.signal);
      assert.equal(signal.aborted, false);
      const step = steps[calls++];
      if (step === "timeout") {
        controller.abort(new DOMException("deadline", "TimeoutError"));
        throw signal.reason;
      }
      if (step === "redirect") throw new TypeError("unexpected redirect");
      if (step === "abort") throw new DOMException("cancelled", "AbortError");
      const limited = step.startsWith("429");
      const retryAfter = step.match(/ after (.+)$/)?.[1];
      return {
        status: limited ? 429 : step === "HTTP failure" ? 503 : 200,
        redirected: step.includes("redirected"),
        url: step.includes("wrong URL") ? url + ".other" : url,
        headers: new Headers(retryAfter && { "Retry-After": retryAfter }),
        body: {
          async cancel() {
            if (!step.includes("stalled")) return;
            controller.abort(new DOMException("deadline", "TimeoutError"));
            throw signal.reason;
          },
        },
        async arrayBuffer() {
          if (step === "body timeout") {
            controller.abort(new DOMException("deadline", "TimeoutError"));
            throw new DOMException("body aborted", "AbortError");
          }
          assert.equal(step, "wrong bytes");
          return Buffer.from("wrong");
        },
      };
    });
    await assert.rejects(prepare(app), expected);
    assert.equal(calls, steps.length);
    assert.deepEqual(waited, waits);
    assert.deepEqual(await readdir(app), []);
  });
}

test("a supplied checkout stays offline and survives a failed run", async (t) => {
  const checkout = await mkdtemp(join(tmpdir(), "proof-app-"));
  t.after(() => rm(checkout, { recursive: true, force: true }));
  const notes = join(checkout, "notes.txt");
  await writeFile(notes, "keep");
  const fetch = t.mock.method(globalThis, "fetch", () => assert.fail("Unexpected download"));

  await assert.rejects(
    withCheckout(checkout, (path) => {
      assert.equal(path, checkout);
      throw new Error("child failed");
    }),
    /child failed/,
  );
  assert.deepEqual(await readdir(checkout), ["notes.txt"]);
  assert.equal(await readFile(notes, "utf8"), "keep");
  assert.equal(fetch.mock.callCount(), 0);
});

test("stop before either run on a digest mismatch", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => ({
    url,
    status: 200,
    redirected: false,
    arrayBuffer: async () => Buffer.from("wrong"),
  }));
  await assert.rejects(withCheckout(undefined, () => assert.fail("Started a run")), mismatch);
  assert.equal(fetch.mock.callCount(), 1);
});
