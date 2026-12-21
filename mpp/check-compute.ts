// Node 24.20+ on the 24.x line. No dependencies, configuration or wallet.
// Both requests are anonymous GETs to a fixed origin. Never submit a quote.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const origin = "https://primitivesystems.dev";
type JsonObject = Record<string, unknown>;
type Request = (url: string, options: RequestInit) => Promise<Response>;

function record(value: unknown): JsonObject {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw Error("Invalid discovery response.");
  }
  return value as JsonObject;
}

export async function checkCompute(request: Request = fetch) {
  async function get(path: "/mpp/credits" | "/openapi.json") {
    const res = await request(origin + path, {
      method: "GET",
      headers: { accept: "application/json" },
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(12_000),
    });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /^application\/json(?:;|$)/i);
    return record(await res.json());
  }
  const info = await get("/mpp/credits");
  assert.equal(info.service, "Primitive Systems");
  assert.equal(info.protocol, "MPP");
  assert.equal(typeof info.enabled, "boolean");
  if (!info.enabled || info.livemode !== true) {
    return { status: "unavailable", paymentSubmitted: false };
  }
  assert.equal(info.method, "stripe");
  assert.equal(info.intent, "charge");
  assert.equal(info.currency, "usd");
  assert.equal(info.subtotalCents, 500);
  assert.equal(info.computeSeconds, 50_000);
  assert.equal(info.quoteHeader, "X-Primitive-Quote");
  assert.equal(info.expiresInSeconds, 600);
  assert.equal(info.documentation, origin + "/docs/machine-payments");

  const spec = await get("/openapi.json");
  // Report only the fixed operation we inspected. Never follow a server override.
  assert.ok(Array.isArray(spec.servers) && spec.servers.length === 1);
  assert.equal(record(spec.servers[0]).url, origin);
  const quote = record(record(record(spec.components).securitySchemes).primitiveQuote);
  assert.equal(quote.type, "apiKey");
  assert.equal(quote.in, "header");
  assert.equal(quote.name, info.quoteHeader);
  const endpoint = record(record(spec.paths)["/mpp/credits"]);
  assert.equal(endpoint.servers, undefined);
  const post = record(endpoint.post);
  assert.equal(post.servers, undefined);
  assert.equal(post.operationId, "purchaseMachineCredit");
  assert.deepEqual(post.security, [
    { primitiveQuote: [] },
    { primitiveQuote: [], paymentProof: [] },
  ]);
  const responses = record(post.responses);
  assert.ok(Object.hasOwn(responses, "403"));
  const headers = record(record(responses["402"]).headers);
  assert.equal(record(headers["WWW-Authenticate"]).required, true);
  const offers = record(post["x-payment-info"]).offers;
  assert.ok(Array.isArray(offers) && offers.length === 1);
  const offer = record(offers[0]);
  for (const key of ["method", "intent", "currency"]) {
    assert.equal(offer[key], info[key]);
  }
  // Tax depends on the owner's address. Null is never a zero-dollar quote.
  assert.equal(offer.amount, null);
  return {
    status: "advertised",
    challenge: {
      method: "POST",
      url: origin + "/mpp/credits",
      operationId: "purchaseMachineCredit",
      approvalHeader: "X-Primitive-Quote",
      responseHeader: "WWW-Authenticate",
      requested: false,
    },
    billingUnit: "One workspace credit refill",
    method: "stripe",
    currency: "usd",
    subtotalCents: info.subtotalCents,
    plusTax: true,
    computeSeconds: info.computeSeconds,
    ownerApprovalRequired: true,
    workspaceEligibilityVerified: false,
    paymentSubmitted: false,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 2) throw Error("No command line inputs");
    console.log(JSON.stringify(await checkCompute(), null, 2));
  } catch {
    // Keep untrusted response text and headers out of the terminal.
    console.error("Could not verify the public offer. Stop before payment.");
    process.exitCode = 1;
  }
}
