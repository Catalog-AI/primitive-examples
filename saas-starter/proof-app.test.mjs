import assert from "node:assert/strict";
import { hash } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { prepare, revision } from "./proof-app.mjs";

const name = "lib/db/queries.ts";
const url = `https://raw.githubusercontent.com/nextjs/saas-starter/${revision}/${name}`;
const mismatch = { name: "AssertionError", actual: hash("sha256", "wrong") };

// Deliberately wrong bytes let us observe the real digest check after a retry
// without embedding a copy of the upstream file in this test.
for (const [steps, expected] of [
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
]) {
  test(steps.join(" then "), async (t) => {
    const app = await mkdtemp(join(tmpdir(), "proof-app-"));
    t.after(() => rm(app, { recursive: true, force: true }));
    let controller;
    let calls = 0;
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
      return {
        status: step === "HTTP failure" ? 503 : 200,
        redirected: step === "redirected response",
        url: step === "wrong URL" ? url + ".other" : url,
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
    assert.deepEqual(await readdir(app), []);
  });
}
