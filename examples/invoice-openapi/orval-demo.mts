import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { getInvoiceWorkerForANodeAPI as createClient, type InvoiceRequest } from "./invoice.ts";

type Client = ReturnType<typeof createClient>;

// Use only when you intend to create a job.
async function saveAndRead(api: Client, invoice: InvoiceRequest) {
  const { id } = invoice;
  const saved = await api.submitInvoice(invoice);
  if (saved.status === 409) throw new Error("409 conflict. Stop and check the saved request.");
  const path = `/invoices/${id}`;
  if (saved.status !== 202 || saved.data?.statusUrl !== path || saved.headers.get("location") !== path) {
    throw new Error(`POST ${saved.status}. Save unconfirmed.`);
  }
  return read(api, id);
}

// Use the original input after a lost reply. A GET by ID alone can't verify it.
async function confirmAndRead(api: Client, invoice: InvoiceRequest) {
  const { id } = invoice;
  const path = `/invoices/${id}`;
  const found = await api.confirmInvoice(invoice);
  if (found.status === 409) throw new Error("409 conflict. Stop and check the saved request.");
  if (found.status !== 200 || found.data?.statusUrl !== path || found.headers.get("location") !== path ||
      (found.data.status !== "pending" && found.data.status !== "succeeded")) {
    throw new Error(`Confirmation ${found.status}. Save unconfirmed.`);
  }
  if (found.data.status === "pending") return { status: found.data.status };
  return read(api, id);
}

async function read(api: Client, id: string) {
  const job = await api.getInvoice(id);
  if (job.status === 202 && job.data.status === "pending") return job.data;
  if (job.status === 200 && job.data.status === "succeeded") return job.data;
  throw new Error(`GET ${job.status}. Result unavailable.`);
}

// Run the exercise in a fresh private queue, including on repeat invocations.
const root = mkdtempSync(join(tmpdir(), "orval-invoice-"));
try {
  const repo = process.argv[2];
  assert(repo, "Pass the root of the examples checkout used to generate invoice.ts.");
  const cli = resolve(repo, "examples/first-worker.mjs");
  const options = { env: {}, timeout: 30_000, encoding: "utf8" } as const;
  execFileSync(process.execPath, [cli, "--init", "--example"], { ...options, cwd: root });
  const cwd = join(root, "invoice-worker");
  const route = pathToFileURL(join(cwd, "route.mjs"));
  const { handleInvoiceRequest } = await import(route.href);

  // Only this test handler assigns owners directly. Real servers authenticate every call.
  const calls: string[] = [];
  function client(owner: string, loseReply = false) {
    return createClient(async (url, init) => {
      const request = new Request(`https://invoices.invalid${url}`, init);
      calls.push(`${request.method} ${url}`);
      const response: Response = await handleInvoiceRequest(request, owner);
      if (loseReply) {
        assert.equal(response.status, 202);
        throw new TypeError("Lost POST reply");
      }
      return response;
    });
  }

  function work() {
    const output = execFileSync(process.execPath, ["first-job/worker.mjs", "work-next"], { ...options, cwd });
    return JSON.parse(output).status;
  }

  const alice = client("alice");
  const bob = client("bob");
  const invoice = { id: "november", cents: [50, 75, 125] };
  const check = "POST /invoices/requests/confirm";
  const get = "GET /invoices/november";

  await assert.rejects(saveAndRead(client("alice", true), invoice), /Lost POST reply/);
  await assert.rejects(confirmAndRead(alice, { ...invoice, cents: [125, 75, 50] }), /409 conflict/);
  await assert.rejects(confirmAndRead(bob, invoice), /Confirmation 503/);
  assert.deepEqual(await confirmAndRead(alice, invoice), { status: "pending" });
  assert.deepEqual(calls, ["POST /invoices", check, check, check]);
  calls.length = 0;

  assert.equal(work(), "succeeded");
  assert.deepEqual(await confirmAndRead(alice, invoice), {
    status: "succeeded", result: { count: 3, total: 250 },
  });
  assert.deepEqual(calls, [check, get]);
  calls.length = 0;

  // Bob wants a new invoice under his own account. A confirmed 202 lets him poll directly.
  assert.deepEqual(await saveAndRead(bob, { ...invoice, cents: [7] }), { status: "pending" });
  assert.equal(work(), "succeeded");
  assert.deepEqual(await read(bob, invoice.id), { status: "succeeded", result: { count: 1, total: 7 } });
  assert.deepEqual(calls, ["POST /invoices", get, get]);
  assert.equal(work(), "idle");
  console.log("Lost reply recovered. Conflict stopped before GET. Alice 250 cents, Bob 7 cents.");
} finally {
  rmSync(root, { recursive: true, force: true });
}
