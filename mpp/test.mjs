import assert from "node:assert/strict";
import { test } from "node:test";
import { randomBytes } from "node:crypto";
import { Challenge } from "mppx";
import { inspect, endpoint } from "./inspect.mjs";

const purchase = "mpp_" + randomBytes(16).toString("hex");
const token = () => randomBytes(32).toString("base64url");
const input = { purchase, quote: purchase + "." + token(), cents: "553" };
const fake = (alter = () => {}) => async (url, init) => {
  assert.equal(url, endpoint);
  assert.equal(init.redirect, "error");
  assert.equal(init.credentials, "omit");
  assert.equal(init.method, "POST");
  assert.equal(init.body, undefined);
  assert.deepEqual(init.headers, { "X-Primitive-Quote": input.quote });
  const id = token();
  const expires = new Date(Date.now() + 300000).toISOString();
  const info = { id, expires, realm: "primitivesystems.dev", method: "stripe", intent: "charge",
    request: { externalId: purchase, currency: "usd", amount: "553",
      methodDetails: { networkId: "profile_61UucxTBce17agOxWA6UucxSNNSQOgar6KIqGe7nsHCq", livemode: true, paymentMethodTypes: ["card"] } } };
  const problem = { status: 402, purchaseStatus: "approved", purchaseId: purchase, expiresAt: expires,
    computeSeconds: 50000, currency: "usd", challengeId: id, totalCents: 553, taxCents: 53, subtotalCents: 500 };
  alter(info, problem);
  return Response.json(problem, { status: 402, headers: {
    "www-authenticate": Challenge.serialize(Challenge.from(info)) } });
};
test("public GET sends no credentials", async () => {
  const result = await inspect({}, async (url, init) => {
    assert.equal(url, endpoint);
    assert.equal(init.headers, undefined);
    assert.equal(init.method, undefined);
    assert.equal(init.redirect, "error");
    return Response.json({service:"Primitive Systems",method:"stripe",intent:"charge",currency:"usd",
      enabled:false,livemode:true,computeSeconds:50000,subtotalCents:500});
  });
  assert.equal(result.enabled,false);
});
test("validate one synthetic challenge and stop", async () => {
  const result = await inspect(input, fake());
  assert.equal(result.paymentSubmitted, false);
  assert.equal(result.taxCents, 53);
  assert(!JSON.stringify(result).includes(input.quote));
});
test("reject an incomplete approval before sending anything", async () => {
  let calls = 0;
  await assert.rejects(inspect({ quote:input.quote }, async () => { calls++; }));
  assert.equal(calls,0);
});
test("reject substituted, expired, invalid and previously paid offers", async () => {
  for (const alter of [
    h => h.realm = "other.invalid",
    h => h.request.methodDetails.networkId = "profile_other",
    h => h.request.methodDetails.livemode = false,
    h => h.request.amount = "554",
    h => h.request.currency = "eur",
    h => h.request.externalId += "a",
    h => h.expires = new Date(Date.now() - 1000).toISOString(),
    (_, b) => b.taxCents = 54,
    (_, b) => b.challengeId = token(),
    (_, b) => b.purchaseStatus = "credited",
  ]) await assert.rejects(inspect(input, fake(alter)));
  await assert.rejects(inspect(input, async () => Response.json({status:"credited"})));
});
