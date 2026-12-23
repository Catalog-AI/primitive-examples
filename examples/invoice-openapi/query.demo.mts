import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { QueryClient, keepPreviousData } from "@tanstack/query-core";
import createClient from "openapi-fetch";
import type { paths } from "./invoice.d.ts";
import { invoiceView, type View } from "./query.mts";

const root = mkdtempSync(join(tmpdir(), "invoice-query-"));
const cache = new QueryClient({ defaultOptions: { queries: { placeholderData: keepPreviousData } } });
try {
  const run = (cwd: string, ...args: string[]) =>
    execFileSync(process.execPath, args, { cwd, env: {}, encoding: "utf8", timeout: 30_000 });
  run(root, resolve(process.argv[2]), "--init", "--example");
  const app = join(root, "invoice-worker");
  const { handleInvoiceRequest } = await import(pathToFileURL(join(app, "route.mjs")).href);
  const work = () => JSON.parse(run(app, "first-job/worker.mjs", "work-next")).status;

  // Each local transport stands in for a different authenticated server session.
  const calls: string[] = [];
  function api(owner: string, reply = async (_: Request, response: Response) => response) {
    return createClient<paths>({
      baseUrl: "https://invoices.invalid",
      fetch: async (request) => {
        const response = await handleInvoiceRequest(request, owner);
        calls.push(`${request.method} ${response.status}`);
        return reply(request, response);
      },
    });
  }
  let shown: View | undefined;
  const totals: number[] = []; // Catch even a brief display of the previous result.
  const show = (value: View | undefined) => {
    if (value?.status === "succeeded") totals.push(value.result.total);
    shown = value;
  };
  const expect = (value?: View) => assert.deepEqual(shown, value);
  const input = { id: "november", cents: [50, 75, 125] };
  const alice = invoiceView(cache, api("alice", async (_, response) => {
    if (calls.length === 1) throw new TypeError("Lost reply");
    return response;
  }), input, show);
  await alice.send();
  expect({ status: "unconfirmed" });
  await alice.refresh();
  input.cents.reverse(); // Editing the form cannot change the saved retry.
  await alice.send();
  expect({ status: "pending" });
  assert.equal(work(), "succeeded");
  await alice.refresh();
  expect({ status: "succeeded", result: { count: 3, total: 250 } });
  await alice.refresh();
  assert.deepEqual(calls, ["POST 202", "POST 202", "GET 202", "GET 200"]);
  alice.close();
  expect();
  assert.equal(cache.getQueryCache().getAll().length, 0);

  const changed = invoiceView(cache, api("alice"), input, show);
  await changed.send();
  await changed.refresh();
  expect({ status: "conflict" });
  assert.equal(calls.at(-1), "POST 409");
  changed.close();

  // Hold Alice's completed GET until after Bob has opened the same ID.
  const started = Promise.withResolvers<AbortSignal>();
  const release = Promise.withResolvers<void>();
  input.cents.reverse();
  const previous = invoiceView(cache, api("alice", async (request, response) => {
    if (request.method === "GET") {
      started.resolve(request.signal);
      await release.promise;
    }
    return response;
  }), input, show);
  const late = previous.send();
  const signal = await started.promise;
  previous.close();
  assert(signal.aborted);
  const bob = invoiceView(cache, api("bob"), { id: input.id, cents: [7] }, show);
  await bob.send();
  release.resolve();
  await late;
  await new Promise<void>((done) => setImmediate(done));
  expect({ status: "pending" });
  assert.equal(work(), "succeeded");
  await bob.refresh();
  expect({ status: "succeeded", result: { count: 1, total: 7 } });
  assert.deepEqual(totals, [250, 7]);
  bob.close();
  expect();
  assert.equal(cache.getQueryCache().getAll().length, 0);
  assert.equal(work(), "idle");
  console.log("Alice 250 cents. Conflict stopped. Bob 7 cents. Cache empty.");
} finally {
  rmSync(root, { recursive: true, force: true });
}
