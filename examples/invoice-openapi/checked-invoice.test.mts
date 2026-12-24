import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { getInvoiceWorkerForANodeAPI as createClient } from "./invoice.ts";
import { submitChecked } from "./checked-invoice.mts";

const invoice = { id: "november", cents: [50, 75, 125] };
const path = "/invoices/november";

test("confirm once, check later and resume with a new client", async t => {
  const root = mkdtempSync(join(tmpdir(), "checked-invoice-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cli = join(import.meta.dirname, "node_modules/.bin/primitive-first-worker");
  const options = { env: {}, timeout: 30000, encoding: "utf8" } as const;
  execFileSync(process.execPath, [cli, "--init", "--example"], { ...options, cwd: root });
  const cwd = join(root, "invoice-worker");
  const { handleInvoiceRequest } = await import(pathToFileURL(join(cwd, "route.mjs")).href);
  const worker = (action: string) => JSON.parse(execFileSync(process.execPath,
    ["first-job/worker.mjs", action], { ...options, cwd }));

  const calls: string[] = [];
  let lostReply: number | undefined;
  const connect = () => createClient(async (url, init) => {
    assert.equal(url, init?.method === "POST" ? "/invoices" : path);
    const request = new Request(`https://invoices.invalid${url}`, init);
    calls.push(request.method);
    const response = await handleInvoiceRequest(request, "test-owner");
    if (calls.length === 1) {
      lostReply = response.status;
      throw new Error("The API saved the invoice but the first reply was lost");
    }
    return response;
  });
  assert.deepEqual(await submitChecked(connect(), invoice), { status: "unconfirmed" });
  assert.equal(lostReply, 202);
  assert.deepEqual(worker("summary"), { pending: 1, completed: 0 });
  const client = connect();
  const draft = structuredClone(invoice);
  const job = await submitChecked(client, draft);
  assert.equal(job.status, "accepted");
  draft.cents.push(99);
  assert.deepEqual(await job.read(), { status: "pending" });
  assert.deepEqual(worker("summary"), { pending: 1, completed: 0 });
  assert.equal(worker("work-next").status, "succeeded");

  const completed = { status: "succeeded", result: { count: 3, total: 250 } };
  assert.deepEqual(await job.read(), completed);
  assert.deepEqual(await submitChecked(client, { ...invoice, cents: [125, 75, 50] }), { status: "conflict" });
  const resumed = await submitChecked(connect(), invoice);
  assert.equal(resumed.status, "accepted");
  assert.deepEqual(await resumed.read(), completed);
  assert.deepEqual(calls, ["POST", "POST", "GET", "GET", "POST", "POST", "GET"]);
  assert.deepEqual(worker("summary"), { pending: 0, completed: 1 });
});

test("reject bad input and do not follow an unrelated receipt", async () => {
  const calls: string[] = [];
  const client = createClient(async (_, init) => {
    calls.push(init?.method ?? "GET");
    return Response.json({ statusUrl: "/invoices/other" }, { status: 202, headers: { location: path } });
  });
  assert.deepEqual(await submitChecked(client, { ...invoice, cents: ["50"] }), { status: "invalid-input" });
  assert.deepEqual(await submitChecked(client, { ...invoice, owner: "other" }), { status: "invalid-input" });
  assert.deepEqual(await submitChecked(client, invoice), { status: "unconfirmed" });
  assert.deepEqual(calls, ["POST"]);

  const wrongLocation = createClient(async () => Response.json({ statusUrl: path }, {
    status: 202, headers: { location: "/invoices/other" },
  }));
  assert.deepEqual(await submitChecked(wrongLocation, invoice), { status: "unconfirmed" });
});

test("never show malformed or mismatched results", async () => {
  const cases = [
    [202, { status: "pending", result: { count: 3, total: 250 } }, "invalid-response"],
    [200, { status: "pending" }, "invalid-response"],
    [200, { status: "succeeded" }, "invalid-response"],
    [200, { status: "succeeded", result: { count: 3, total: "250" } }, "invalid-response"],
    [200, { status: "succeeded", result: { count: 3, total: 251 } }, "mismatch"],
    [200, { status: "succeeded", result: { count: 2, total: 250 } }, "mismatch"],
    [503, { status: "unknown" }, "unknown"],
  ] as const;
  for (const [status, body, expected] of cases) {
    const client = createClient(async (_, init) => init?.method === "POST"
      ? Response.json({ statusUrl: path }, { status: 202, headers: { location: path } })
      : Response.json(body, { status }));
    const job = await submitChecked(client, invoice);
    assert.equal(job.status, "accepted");
    assert.deepEqual(await job.read(), { status: expected });
  }
});
