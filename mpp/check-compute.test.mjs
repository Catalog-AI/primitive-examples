import test from "node:test";
import assert from "node:assert/strict";
import { checkCompute } from "./check-compute.ts";

function fixture() {
  const info = {
    service: "Primitive", protocol: "MPP", intent: "charge", method: "stripe",
    currency: "usd", enabled: true, livemode: true, subtotalCents: 500,
    computeSeconds: 50000, quoteHeader: "X-Primitive-Quote", expiresInSeconds: 600,
    documentation: "https://primitivesystems.dev/docs/machine-payments",
  };
  const offer = { method: "stripe", intent: "charge", currency: "usd", amount: null };
  const post = {
    operationId: "purchaseMachineCredit",
    security: [{ primitiveQuote: [] }, { primitiveQuote: [], paymentProof: [] }],
    responses: { "402": { headers: { "WWW-Authenticate": {} } } },
    "x-payment-info": { offers: [offer] },
  };
  const urls = [];
  const read = async (url, options) => {
    assert.equal(options.method, "GET");
    assert.deepEqual(options.headers, { accept: "application/json" });
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    assert.equal(options.body, undefined);
    assert.equal(url, "https://primitivesystems.dev" + ["/mpp/credits", "/openapi.json"][urls.length]);
    urls.push(url);
    return Response.json(urls.length === 1 ? info : { paths: { "/mpp/credits": { post } } });
  };
  return { info, offer, post, urls, read };
}
test("only fixed public GETs and never a quote or payment", async () => {
  const f = fixture();
  const a = await checkCompute(f.read);
  assert.equal(f.urls.length, 2);
  assert.equal(a.status, "advertised");
  assert.equal(a.plusTax, true);
  assert.equal(a.paymentSubmitted, false);
  assert.equal(a.workspaceEligibilityVerified, false);
});
for (const key of ["enabled", "livemode"]) {
  test(key + " off stops immediately", async () => {
    const f = fixture();
    f.info[key] = false;
    assert.deepEqual(await checkCompute(f.read), { status: "unavailable", paymentSubmitted: false });
    assert.equal(f.urls.length, 1);
  });
}
for (const [name, edit] of [
  ["unexpected service", f => f.info.service = "Primitive Plus"],
  ["price changed", f => f.info.subtotalCents++],
  ["credit changed", f => f.info.computeSeconds--],
  ["method mismatch", f => f.offer.method = "other"],
  ["zero is not the dynamic total", f => f.offer.amount = "0"],
  ["missing challenge", f => delete f.post.responses["402"]],
  ["missing authorization", f => f.post.security = [{}]],
  ["invalid mode", f => f.info.enabled = "true"],
  ["no offer", f => delete f.post["x-payment-info"]],
]) {
  test(name, async () => {
    const f = fixture();
    edit(f);
    await assert.rejects(checkCompute(f.read));
  });
}
test("reject unexpected non-JSON response", async () => {
  await assert.rejects(checkCompute(async () => new Response("interstitial")));
});
