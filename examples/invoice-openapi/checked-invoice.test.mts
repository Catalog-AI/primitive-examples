import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { getInvoiceWorkerForANodeAPI as createClient } from "./invoice.ts";
import { confirmChecked, submitChecked } from "./checked-invoice.mts";

const invoice = { id: "november", cents: [50, 75, 125] };
const reordered = { ...invoice, cents: [125, 75, 50] };
const path = "/invoices/november";
const submit = "POST /invoices";
const confirm = "POST /invoices/requests/confirm";
const read = `GET ${path}`;

test("recover a dropped 202 with a new client, without submitting again", async t => {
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
  const connect = (owner = "test-owner") => createClient(async (url, init) => {
    const request = new Request(`https://invoices.invalid${url}`, init);
    calls.push(`${request.method} ${url}`);
    const response = await handleInvoiceRequest(request, owner);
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
  const job = await confirmChecked(client, draft);
  assert.equal(job.status, "accepted");
  draft.cents.push(99);
  assert.deepEqual(await job.read(), { status: "pending" });

  // Another owner, a missing job and different input must not confirm or save anything.
  assert.deepEqual(await confirmChecked(connect("other-owner"), invoice), { status: "unconfirmed" });
  assert.deepEqual(await confirmChecked(client, { ...invoice, id: "december" }), { status: "unconfirmed" });
  assert.deepEqual(await confirmChecked(client, reordered), { status: "conflict" });
  assert.deepEqual(worker("summary"), { pending: 1, completed: 0 });
  assert.equal(worker("work-next").status, "succeeded");

  const completed = { status: "succeeded", result: { count: 3, total: 250 } };
  assert.deepEqual(await job.read(), completed);
  const resumed = await confirmChecked(connect(), invoice);
  assert.equal(resumed.status, "accepted");
  assert.deepEqual(await resumed.read(), completed);
  assert.deepEqual(calls, [submit, confirm, read, confirm, confirm, confirm, read, confirm, read]);

  // An intentional repeat finds the same job.
  assert.equal((await submitChecked(client, invoice)).status, "accepted");
  assert.deepEqual(await submitChecked(client, reordered), { status: "conflict" });
  assert.deepEqual(calls.slice(9), [submit, submit]);
  assert.deepEqual(worker("summary"), { pending: 0, completed: 1 });
});

test("a failed check never submits or polls", async () => {
  const calls: string[] = [];
  const connect = (reply: () => Response) => createClient(async (url, init) => {
    calls.push(`${init?.method ?? "GET"} ${url}`);
    return reply();
  });
  const offline = connect(() => { throw new Error("No reply"); });
  assert.deepEqual(await confirmChecked(offline, { ...invoice, cents: ["50"] }), { status: "invalid-input" });
  assert.deepEqual(await confirmChecked(offline, { ...invoice, owner: "other" }), { status: "invalid-input" });
  assert.deepEqual(calls, []);
  assert.deepEqual(await confirmChecked(offline, invoice), { status: "unconfirmed" });
  assert.deepEqual(calls, [confirm]);

  const other = "/invoices/other";
  const found = { statusUrl: path, status: "pending" };
  const unconfirmed = { status: "unconfirmed" };
  const cases: [number, unknown, string | undefined, object][] = [
    [200, found, undefined, unconfirmed],
    [200, found, other, unconfirmed],
    [200, { ...found, statusUrl: other }, path, unconfirmed],
    [200, { ...found, statusUrl: other }, other, unconfirmed],
    [200, { statusUrl: path }, path, unconfirmed],
    [200, { ...found, status: "unknown" }, path, unconfirmed],
    [200, { ...found, result: { count: 3, total: 250 } }, path, unconfirmed],
    [202, { statusUrl: path }, path, unconfirmed],
    [503, { error: "status_unknown" }, undefined, unconfirmed],
    [409, { error: "id_conflict" }, undefined, { status: "conflict" }],
    [400, { error: "invalid_invoice" }, undefined, { status: "rejected", code: 400 }],
    [401, { error: "unauthenticated" }, undefined, { status: "rejected", code: 401 }],
    [413, { error: "too_large" }, undefined, { status: "rejected", code: 413 }],
    [415, { error: "json_required" }, undefined, { status: "rejected", code: 415 }],
  ];
  for (const [status, body, location, expected] of cases) {
    calls.length = 0;
    const client = connect(() => Response.json(body, { status, headers: location ? { location } : undefined }));
    assert.deepEqual(await confirmChecked(client, invoice), expected);
    assert.deepEqual(calls, [confirm]);
  }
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
