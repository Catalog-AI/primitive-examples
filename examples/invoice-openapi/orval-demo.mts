import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { getInvoiceWorkerForANodeAPI as createClient, type InvoiceRequest } from "./invoice.ts";

// Confirm the exact input before reading. An ID alone can refer to an older invoice.
async function saveAndRead(api: ReturnType<typeof createClient>, invoice: InvoiceRequest) {
  const saved = await api.submitInvoice(invoice);
  if (saved.status === 409) throw new Error("409 conflict. Stop and check the saved request.");
  const path = `/invoices/${invoice.id}`;
  if (saved.status !== 202 || saved.data?.statusUrl !== path || saved.headers.get("location") !== path) {
    throw new Error(`POST ${saved.status}. Save unconfirmed.`);
  }

  // Even a completed job returns 202 on POST. Only GET tells us the result.
  const job = await api.getInvoice(invoice.id);
  if (job.status === 202 && job.data.status === "pending") return job.data;
  if (job.status === 200 && job.data.status === "succeeded") return job.data;
  throw new Error(`GET ${job.status}. Result unavailable.`);
}

// Run the exercise in a fresh private queue, including on repeat invocations.
const root = mkdtempSync(join(tmpdir(), "orval-invoice-"));
try {
  const cli = fileURLToPath(new URL("./node_modules/.bin/primitive-first-worker", import.meta.url));
  const options = { env: {}, timeout: 30_000, encoding: "utf8" } as const;
  execFileSync(process.execPath, [cli, "--init", "--example"], { ...options, cwd: root });
  const cwd = join(root, "invoice-worker");
  const route = pathToFileURL(join(cwd, "route.mjs"));
  const { handleInvoiceRequest } = await import(route.href);

  // Only this test handler assigns owners directly. Real servers authenticate both calls.
  let reads = 0;
  function client(owner: string, loseReply = false) {
    return createClient(async (url, init) => {
      assert.equal(url, init?.method === "POST" ? "/invoices" : "/invoices/november");
      const request = new Request(`https://invoices.invalid${url}`, init);
      if (request.method === "GET") reads++;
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
  const changed = { ...invoice, cents: [7] };

  await assert.rejects(saveAndRead(client("alice", true), invoice), /Lost POST reply/);
  await assert.rejects(saveAndRead(alice, changed), /409 conflict/);
  assert.equal(reads, 0);

  for (const [api, input, total] of [[alice, invoice, 250], [bob, changed, 7]] as const) {
    assert.deepEqual(await saveAndRead(api, input), { status: "pending" });
    assert.equal(work(), "succeeded");
    assert.deepEqual(await saveAndRead(api, input), {
      status: "succeeded", result: { count: input.cents.length, total },
    });
  }
  assert.equal(work(), "idle");
  console.log("Lost reply recovered. Conflict stopped before GET. Alice 250 cents, Bob 7 cents.");
} finally {
  rmSync(root, { recursive: true, force: true });
}
