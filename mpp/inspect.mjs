// This example can check a service or inspect an existing approval.
// It has no wallet, accepts no payment credentials and never follows redirects.
import { Challenge } from "mppx";
import { pathToFileURL } from "node:url";

export const endpoint = "https://primitivesystems.dev/mpp/credits";
const profile = "profile_61UucxTBce17agOxWA6UucxSNNSQOgar6KIqGe7nsHCq";
const options = { redirect: "error", cache: "no-store", credentials: "omit" };
function requireMatch(condition) {
  if (!condition) throw new Error("Unverified refill. Stop and check the owner's Billing page.");
}

export async function inspect({ quote, purchase, cents } = {}, request = fetch) {
  if (quote === undefined && purchase === undefined && cents === undefined) {
    const reply = await request(endpoint, { ...options, signal: AbortSignal.timeout(10000) });
    requireMatch(reply.status === 200);
    const service = await reply.json();
    requireMatch((service.service === "Primitive" || service.service === "Primitive Systems") &&
      service.method === "stripe" &&
      service.intent === "charge" && service.livemode === true && typeof service.enabled === "boolean" &&
      service.currency === "usd" && service.subtotalCents === 500 && service.computeSeconds === 50000);
    return { enabled: service.enabled, ownerApprovalRequired: true, subtotalCents: 500,
      plusTax: true, computeSeconds: 50000, paymentSubmitted: false };
  }

  requireMatch(typeof quote === "string" && /^mpp_[a-f0-9]{32}\.[a-zA-Z0-9_-]{43}$/.test(quote));
  requireMatch(purchase === quote.split(".")[0] && typeof cents === "string" &&
    /^[0-9]{3}$/.test(cents) && Number(cents) >= 500 && Number(cents) <= 650);
  const reply = await request(endpoint, { ...options, method: "POST",
    headers: { "X-Primitive-Quote": quote }, signal: AbortSignal.timeout(10000) });
  requireMatch(reply.status === 402);
  const challenge = Challenge.fromResponse(reply);
  const problem = await reply.json();
  const terms = challenge.request;
  const details = terms.methodDetails;
  const expires = Date.parse(challenge.expires);
  requireMatch(challenge.realm === new URL(endpoint).host && challenge.method === "stripe" &&
    challenge.intent === "charge" && /^[A-Za-z0-9_-]{43}$/.test(challenge.id) &&
    expires > Date.now() && expires <= Date.now() + 600000 &&
    terms.currency === "usd" && terms.amount === cents && terms.externalId === purchase &&
    details.networkId === profile && details.livemode === true &&
    details.paymentMethodTypes?.length === 1 && details.paymentMethodTypes[0] === "card");
  requireMatch(problem.status === 402 && problem.purchaseStatus === "approved" &&
    problem.challengeId === challenge.id && problem.purchaseId === purchase &&
    problem.expiresAt === challenge.expires && problem.currency === "usd" &&
    problem.subtotalCents === 500 && problem.totalCents === Number(cents) &&
    problem.taxCents === Number(cents) - 500 && problem.computeSeconds === 50000);
  return { matchedApproval: true, merchant: "Catalog", totalCents: problem.totalCents,
    taxCents: problem.taxCents, expires: challenge.expires, paymentSubmitted: false };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 2) throw Error("No command line inputs");
    const { PRIMITIVE_QUOTE: quote, PRIMITIVE_PURCHASE: purchase, PRIMITIVE_TOTAL_CENTS: cents } = process.env;
    console.log(await inspect({ quote, purchase, cents }));
  } catch {
    console.error("Could not verify. Check the original approval in Billing. No payment submitted.");
    process.exitCode = 1;
  }
}
