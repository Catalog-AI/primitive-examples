import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { createTRPCClient, httpBatchLink, TRPCClientError } from "@trpc/client";
import { handle, type router } from "./router.mts";

// Use the actual tRPC HTTP protocol without a listener. Only the test sets the identity.
function session(owner: string | null) {
  const responses: number[] = [];
  let drop = false;
  const api = createTRPCClient<typeof router>({
    links: [httpBatchLink({
      url: "https://app.invalid/trpc", methodOverride: "POST", maxItems: 4,
      async fetch(url, init) {
        const req = new Request(url, init);
        assert.equal(req.method, "POST");
        assert(!new URL(req.url).searchParams.has("input"));
        const res = await handle(req, owner);
        assert.equal(res.headers.get("cache-control"), "private, no-store");
        responses.push(res.status);
        if (drop) {
          drop = false;
          await res.body?.cancel();
          throw Error("Lost reply");
        }
        return res;
      },
    })],
  });
  return { api, responses, loseNextReply() { drop = true; } };
}

const worker = () => JSON.parse(execFileSync(process.execPath,
  ["invoice-worker/first-job/worker.mjs", "work-next"], { encoding: "utf8" }));
const code = (expected: string) => (error: unknown) =>
  error instanceof TRPCClientError && error.data?.code === expected && error.message === expected;

test("a lost reply, one mixed 207 batch and separate totals for the same ID", async () => {
  const job = { id: "november", cents: ["50", "75", "125"] };
  const initial = session("alice");
  await assert.rejects(session(null).api.submit.mutate(job), code("UNAUTHORIZED"));
  await assert.rejects(initial.api.submit.mutate({ ...job, cents: ["1.5"] }), code("BAD_REQUEST"));
  const forged = { ...job, owner: "bob" };
  await assert.rejects(initial.api.submit.mutate(forged), code("BAD_REQUEST"));
  initial.loseNextReply();
  await assert.rejects(initial.api.submit.mutate(job), /Lost reply/);
  assert.equal(initial.responses.at(-1), 200); // Committed before the simulated disconnect.

  const alice = session("alice");
  const bob = session("bob");
  await assert.rejects(bob.api.status.query(job.id), code("SERVICE_UNAVAILABLE"));
  const [retry, conflict] = await Promise.allSettled([
    alice.api.submit.mutate(job),
    alice.api.submit.mutate({ ...job, cents: ["99"] }),
  ]);
  assert.deepEqual(retry, { status: "fulfilled", value: { id: job.id } });
  assert.equal(conflict.status, "rejected");
  assert.ok(code("CONFLICT")(conflict.reason));
  assert.deepEqual(alice.responses, [207]); // One HTTP batch, two different outcomes.
  assert.deepEqual(await alice.api.status.query(job.id), { status: "pending" });

  assert.equal(worker().status, "succeeded");
  assert.equal(worker().status, "idle");
  assert.deepEqual(await alice.api.status.query(job.id), { status: "succeeded", count: 3, total: 250 });
  await assert.rejects(bob.api.status.query(job.id), code("SERVICE_UNAVAILABLE"));
  await bob.api.submit.mutate({ id: job.id, cents: ["99"] });
  assert.equal(worker().status, "succeeded");
  assert.deepEqual(await bob.api.status.query(job.id), { status: "succeeded", count: 1, total: 99 });
  await alice.api.submit.mutate(job);
  assert.equal(worker().status, "idle");
  assert.deepEqual(await alice.api.status.query(job.id), { status: "succeeded", count: 3, total: 250 });
});
