import test from "node:test";
import assert from "node:assert/strict";
import { checkCompute } from "./check-compute.ts";

function fixture() {
  const info = {
    service: "Primitive Systems", protocol: "MPP", intent: "charge", method: "stripe",
    currency: "usd", enabled: true, livemode: true, subtotalCents: 500,
    computeSeconds: 50000, quoteHeader: "X-Primitive-Quote", expiresInSeconds: 600,
    documentation: "https://primitivesystems.dev/docs/machine-payments",
  };
  const offer = { method: "stripe", intent: "charge", currency: "usd", amount: null };
  const post = {
    operationId: "purchaseMachineCredit",
    security: [{ primitiveQuote: [] }, { primitiveQuote: [], paymentProof: [] }],
    responses: { "402": { headers: { "WWW-Authenticate": { required: true } } }, "403": {} },
    "x-payment-info": { offers: [offer] },
  };
  const quote = { type: "apiKey", in: "header", name: info.quoteHeader };
  const spec = {
    servers: [{ url: "https://primitivesystems.dev" }],
    components: { securitySchemes: { primitiveQuote: quote } },
    paths: { "/mpp/credits": { post } },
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
    return Response.json(urls.length === 1 ? info : spec);
  };
  return { info, offer, spec, quote, post, urls, read };
}
test("only fixed public GETs and never a quote or payment", async () => {
  const f = fixture();
  const a = await checkCompute(f.read);
  assert.equal(f.urls.length, 2);
  assert.equal(a.status, "advertised");
  assert.deepEqual(a.challenge, {
    method: "POST",
    url: "https://primitivesystems.dev/mpp/credits",
    operationId: "purchaseMachineCredit",
    approvalHeader: "X-Primitive-Quote",
    responseHeader: "WWW-Authenticate",
    requested: false,
  });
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
  ["price changed", f => f.info.subtotalCents++],
  ["credit changed", f => f.info.computeSeconds--],
  ["method mismatch", f => f.offer.method = "other"],
  ["zero is not the dynamic total", f => f.offer.amount = "0"],
  ["different server", f => f.spec.servers[0].url = "https://example.invalid"],
  ["path overrides the server", f => f.spec.paths["/mpp/credits"].servers = []],
  ["operation overrides the server", f => f.post.servers = [{ url: "https://example.invalid" }]],
  ["quote moved to query", f => f.quote.in = "query"],
  ["quote header mismatch", f => f.quote.name = "Authorization"],
  ["missing approval response", f => delete f.post.responses["403"]],
  ["missing challenge", f => delete f.post.responses["402"]],
  ["optional challenge header", f => f.post.responses["402"].headers["WWW-Authenticate"].required = false],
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
