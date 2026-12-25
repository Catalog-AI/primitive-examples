import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { ORPCError, safe } from "@orpc/client";
import { invoiceClient } from "./client.mts";
import { handle } from "./router.mts";

const url = "https://app.invalid/rpc";
const work = () => JSON.parse(execFileSync(process.execPath,
  ["invoice-worker/first-job/worker.mjs", "work-next"], { encoding: "utf8" })).status;
const code = (expected: string) => (error: unknown) => error instanceof ORPCError && error.code === expected;

// Use the real Fetch protocol without a listener. Only this test sets the session directly.
function session(owner: string | null, lose = 0, afterDrop = () => {}) {
  const calls: string[] = [];
  const api = invoiceClient(url, async request => {
    assert.equal(request.method, "POST");
    assert.equal(new URL(request.url).search, "");
    const response = await handle(request, owner);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    calls.push(new URL(request.url).pathname + " " + response.status);
    if (lose-- > 0) {
      await response.body?.cancel();
      afterDrop();
      throw new TypeError("Connection closed before the client read the reply");
    }
    return response;
  });
  return { api, calls };
}

test("lose a save and the first read, then finish one job", async () => {
  const invoice = { id: "november", cents: ["50", "75", "125"] };
  const first = session("alice", 1);
  await assert.rejects(first.api.submit(invoice), /No response/);
  assert.deepEqual(first.calls, ["/rpc/submit 200"]);

  // Reopen the page. The form changes between attempts, but the retry checks the original.
  const form = structuredClone(invoice);
  const reopened = session("alice", 1, () => { form.cents.reverse(); });
  assert.deepEqual(await reopened.api.check(form), { status: "pending" });
  assert.deepEqual(reopened.calls, ["/rpc/check 200", "/rpc/check 200"]);

  assert.equal(work(), "succeeded");
  const changed = await safe(reopened.api.check(form));
  assert.ok(changed.isDefined);
  assert.equal(changed.error.code, "CONFLICT"); // Same total, wrong order.
  assert.deepEqual(await reopened.api.check(invoice), {
    status: "succeeded", result: { count: 3, total: 250 },
  });
  assert.deepEqual(reopened.calls.slice(2), ["/rpc/check 409", "/rpc/check 200"]);
  assert.equal(work(), "idle");
});

test("a missing receipt and exhausted reads never enqueue a replacement", async () => {
  const invoice = { id: "december", cents: ["99"] };
  const alice = session("alice");
  const absent = await safe(alice.api.check(invoice));
  assert.ok(absent.isDefined);
  assert.equal(absent.error.code, "RECEIPT_UNKNOWN");
  assert.deepEqual(alice.calls, ["/rpc/check 503"]);

  const offline = session("alice", 2);
  await assert.rejects(offline.api.check(invoice), /No response/);
  assert.deepEqual(offline.calls, ["/rpc/check 503", "/rpc/check 503"]);
  assert.equal(work(), "idle");
});

test("acknowledge the saved request and keep accounts separate", async () => {
  const invoice = { id: "january", cents: ["300"] };
  const changed = { ...invoice, cents: ["1"] };
  const alice = session("alice");
  const bob = session("bob");
  assert.deepEqual(await alice.api.submit(invoice), { id: "january", status: "pending" });
  await assert.rejects(alice.api.submit(changed), code("CONFLICT"));
  await assert.rejects(bob.api.check(invoice), code("RECEIPT_UNKNOWN"));
  await assert.rejects(bob.api.check(changed), code("RECEIPT_UNKNOWN"));
  assert.equal(work(), "succeeded");
  await bob.api.submit(changed);
  assert.equal(work(), "succeeded");
  assert.deepEqual(await bob.api.check(changed), { status: "succeeded", result: { count: 1, total: 1 } });
  assert.deepEqual(await alice.api.check(invoice), { status: "succeeded", result: { count: 1, total: 300 } });
  assert.equal(work(), "idle");
});

test("reject signed-out, forged and invalid requests before saving", async () => {
  const invoice = { id: "february", cents: ["300"] };
  const anonymous = session(null).api;
  await assert.rejects(anonymous.submit(invoice), code("UNAUTHORIZED"));
  await assert.rejects(anonymous.check(invoice), code("UNAUTHORIZED"));
  const api = session("alice").api;
  const forged = { ...invoice, owner: "bob" };
  await assert.rejects(api.submit(forged), code("BAD_REQUEST"));
  await assert.rejects(api.submit({ ...invoice, cents: ["1.5"] }), code("BAD_REQUEST"));
  await assert.rejects(api.check({ ...invoice, cents: [] }), code("BAD_REQUEST"));
  await assert.rejects(api.submit({ ...invoice, cents: ["1".repeat(16_385)] }), code("PAYLOAD_TOO_LARGE"));
  assert.equal((await handle(new Request(url + "/submit"), "alice")).status, 405);
  const text = new Request(url + "/submit", { method: "POST", body: "invalid" });
  assert.equal((await handle(text, "alice")).status, 415);
  assert.equal(work(), "idle");
});

test("signing out stops the reader before it can retry under a new session", async () => {
  const controller = new AbortController();
  const alice = session("alice", 1, () => controller.abort());
  const invoice = { id: "march", cents: ["100"] };
  await assert.rejects(alice.api.check(invoice, controller.signal), (error: unknown) =>
    error instanceof TypeError || (error instanceof Error && error.name === "AbortError"));
  assert.deepEqual(alice.calls, ["/rpc/check 503"]);
});
