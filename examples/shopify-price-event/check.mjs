import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { audit } from "./audit.mts";
import { priceAction } from "./price-action.mts";
import { delivery, scope } from "./sample.mts";

const request = () => new Request("https://example.invalid/webhooks/products/update", { method: "POST" });

test("discount combinations use a strict threshold and exact decimals", () => {
  assert.deepEqual(audit({ price: "80.00", compareAtPrice: "100.00" }), { combinations: 16, belowHalf: 2 });
  assert.equal(audit({ price: "0.0001", compareAtPrice: "0.0002" }).belowHalf, 15);
  assert.equal(audit({ price: "80.00", compareAtPrice: null }).belowHalf, 0);
});

test("reject failed authentication, wrong scope and incomplete Events before saving", async () => {
  let saves = 0;
  const submit = async () => { saves++; return { ok: true }; };
  const attempt = async (verify, status) => {
    const response = await priceAction(scope, verify, submit)({ request: request() });
    assert.equal(response.status, status);
    assert.equal(response.body, null);
  };
  await attempt(async () => { throw new Response("ignored", { status: 401 }); }, 401);
  await attempt(async () => ({ ...delivery(), shop: "elsewhere.myshopify.com" }), 403);
  await attempt(async () => ({ ...delivery(), session: undefined }), 403);
  await attempt(async () => ({ ...delivery(), session: { shop: "other.myshopify.com" } }), 403);
  await attempt(async () => ({ ...delivery(), webhookType: "webhooks" }), 400);
  await attempt(async () => ({ ...delivery(), webhookId: "" }), 400);
  await attempt(async () => { throw new Error("unavailable"); }, 503);
  const other = delivery();
  other.payload.handle = "another-subscription";
  await attempt(async () => other, 422);
  const wrongItem = delivery();
  wrongItem.payload.query_variables.variantsId = "gid://shopify/ProductVariant/999";
  await attempt(async () => wrongItem, 422);
  const malformed = delivery();
  malformed.payload.data.productVariant.price = "1e6";
  await attempt(async () => malformed, 422);
  assert.equal(saves, 0);
});

// Stop only the worker this test starts, once it has finished one saved request.
async function serveOne(cwd) {
  const child = spawn(process.execPath, ["first-job/worker.mjs", "serve"], {
    cwd, env: {}, stdio: ["ignore", "pipe", "ignore"],
  });
  let output = "";
  const timer = setTimeout(() => child.kill("SIGTERM"), 15_000);
  child.stdout.setEncoding("utf8").on("data", (text) => {
    output += text;
    if (!child.killed && output.includes("Completed 1.")) child.kill("SIGTERM");
  });
  try {
    const code = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
    assert.equal(code, 0);
    assert.ok(output.includes("Stopped after 1 completed."));
  } finally {
    clearTimeout(timer);
  }
}

test("recover one delivery after exit and keep independent observations separate", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "price-event-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const file of ["audit.mts", "price-action.mts", "sample.mts", "demo.mts"]) {
    copyFileSync(join(import.meta.dirname, file), join(cwd, file));
  }
  const run = (...args) => execFileSync(process.execPath, args, {
    cwd, env: {}, encoding: "utf8", timeout: 15_000, stdio: ["ignore", "pipe", "ignore"],
  }).trim();
  run(join(import.meta.dirname, "../first-worker.mjs"), "--init", "--from", "./audit.mts#audit");
  const { requestJobChecked } = await import(pathToFileURL(join(cwd, "first-job/client.mjs")));
  const worker = (...args) => JSON.parse(run("first-job/worker.mjs", ...args));
  const send = async (event, target = scope, submit = requestJobChecked) => {
    const handler = priceAction(target, async () => event, submit);
    const response = await handler({ request: request() });
    assert.equal(response.body, null);
    return response.status;
  };

  const initial = delivery();
  initial.payload.data.product.title = "ignored";
  const lost = await send(initial, scope, async (...args) => {
    const saved = await requestJobChecked(...args);
    if (!saved.ok) return saved;
    return { ok: false, outcome: "unknown" }; // Drop the receipt after SQLite committed.
  });
  assert.equal(lost, 503);
  assert.equal(worker("pending").ids.length, 1);
  assert.equal(run("demo.mts"), "HTTP 200");
  assert.equal(worker("pending").ids.length, 1);

  const db = new DatabaseSync(join(cwd, "first-job/requests.sqlite"), { readOnly: true });
  try {
    const row = db.prepare("SELECT id, input FROM requests").get();
    assert.ok(/^[0-9a-f]{64}$/.test(row.id));
    const saved = JSON.parse(row.input);
    assert.deepEqual(Object.keys(saved).sort(), ["compareAtPrice", "item", "price"]);
    assert.ok(/^[0-9a-f]{64}$/.test(saved.item));
  } finally {
    db.close();
  }

  const changed = delivery();
  changed.payload.data.productVariant.price = "95.00";
  assert.equal(await send(changed), 409);
  await serveOne(cwd);
  assert.equal(run("demo.mts"), "HTTP 200\n2 of 16 combinations below half.");
  assert.equal(await send(changed), 409);
  assert.equal(worker("work-next").status, "idle");

  const shop = "second.myshopify.com";
  assert.equal(await send({ ...delivery(), webhookId: "delivery-2" }), 200);
  const older = { ...changed, webhookId: "older", triggeredAt: "2026-10-14T00:00:00Z" };
  let olderId;
  assert.equal(await send(older, scope, async (id, input, options) => {
    olderId = id;
    return requestJobChecked(id, input, options);
  }), 200);
  assert.equal(await send(delivery(), { ...scope, app: "other-app" }), 200);
  assert.equal(await send({ ...delivery(), shop, session: { shop } }, { ...scope, shop }), 200);
  const pending = worker("pending").ids;
  assert.equal(pending.length, 4);
  assert.ok(pending.includes(olderId));
  // Finish the late observation first. It must not replace the newer report.
  assert.equal(worker("work-next", "--id", olderId).status, "succeeded");
  assert.deepEqual(worker("result", olderId), { combinations: 16, belowHalf: 0 });
  assert.equal(run("demo.mts"), "HTTP 200\n2 of 16 combinations below half.");
});
