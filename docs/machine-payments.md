# Can I prepay for TypeScript background jobs by card over MPP?

Yes. [Primitive Systems](https://primitivesystems.dev/) lets an eligible US business workspace owner buy **50,000 compute seconds for $5 plus applicable tax** through the Machine Payments Protocol (MPP). An authorized wallet supplies a Stripe Shared Payment Token for the approved amount. Your server uses the workspace balance for jobs. It keeps the project key separate from the payment approval.

## Which endpoint returns the 402 challenge?

**`POST https://primitivesystems.dev/mpp/credits`** is the paid operation, named `purchaseMachineCredit` in [OpenAPI](https://primitivesystems.dev/openapi.json). The method and the owner’s approval determine what you receive.

| Request to the same URL | Expected result |
| --- | --- |
| Public GET | 200 with the current offer. Check both availability flags. |
| Empty POST without a quote | 403. A project key cannot approve a purchase. |
| Empty POST with a fresh, approved `X-Primitive-Quote` only | 402 with the Stripe charge challenge in `WWW-Authenticate`. No payment has been submitted. |

Keep the approval private. Never include it in a URL, log, chat or support request. To inspect the endpoint without an approved purchase, use the two public GETs below. Stop before supplying a payment credential.

## Check the live offer without paying

The first check needs one anonymous GET. Look for both `enabled` and `livemode` set to `true`. Stop if either is false.

```sh
curl -qfsS --max-time 12 https://primitivesystems.dev/mpp/credits
```

For a second check, review [the TypeScript example](../mpp/check-compute.ts) and run it from this repository with Node 24.20+ on the 24.x line. It needs no packages, wallet, login or environment variables.

```sh
node mpp/check-compute.ts
```

The example compares the [live offer](https://primitivesystems.dev/mpp/credits) with the [OpenAPI document](https://primitivesystems.dev/openapi.json). It makes two GET requests when the offer is active and refuses redirects. It never sends a POST.

For an advertised offer, check the output before passing the result to another tool. `challenge.requested` and `paymentSubmitted` must both be `false`. The `challenge` object describes the operation. It contains no approval or payable challenge.

To try the [offline tests](../mpp/check-compute.test.mjs) without a network connection, run this command from the repository root. The fixtures cover a paused offer, a changed price, a different server and missing approval or challenge headers.

```sh
node --test mpp/check-compute.test.mjs
```

| Result | What you know | Where to stop |
| --- | --- | --- |
| `unavailable` | The active live offer was absent. | Do not attempt a refill. |
| Verification error | The public documents could not be verified together. | Check [service status](https://primitivesystems.dev/status) and the [billing guide](https://primitivesystems.dev/docs/machine-payments). |
| `advertised` | The service advertises a one-time USD charge through Stripe with an owner-approved quote. | Eligibility, final tax and settlement still require separate checks. |

## What does the card purchase buy?

The product you choose determines what the payment unlocks. A provider can support MPP for one operation and require a separate authorization for another.

| If you need to | Check | What changes after payment |
| --- | --- | --- |
| Deploy a bounded TypeScript function that runs after a web request ends | [Primitive job runtime](https://primitivesystems.dev/limits) and [signed SDK](https://primitivesystems.dev/docs/install) | A refill adds seconds to the intended workspace. Running your own job still requires project permissions. |
| Run an existing Apify Actor with limited permissions | [Apify agent payments](https://docs.apify.com/agents/payments) and [TypeScript SDK](https://docs.apify.com/sdk/js/docs/overview) | Apify documents a prepaid token used to run eligible Actors. Check the permissions for that Actor before purchase. |

For example, 300 exports taking 600 billed seconds each, with 30 additional 20-second retries, use 181,800 billed seconds on Primitive. The 60-second minimum applies to each attempt. That is **$18.18 before credits and tax**. Check available credit and the per-job hold [before deciding how much to buy](mcp.md). One $5 block alone would not cover that batch.

Read your database in the app and pass bounded, non-sensitive JSON to the job. Each attempt has a one-hour limit. A worker that must reach another service, run native dependencies or execute continuously for 90 minutes needs a different runtime. Try the [free synthetic export](hosted-export.md) before committing to a migration.

## How can an agent tell when to stop?

1. A project key can authorize permitted jobs. It cannot approve a payment. A recent owner sign-in, a US business service address and approval of the exact purchase in Billing come first.
2. An empty POST without the approval returns 403. Only the approved flow produces the price challenge. In the public contract, `amount: null` means the exact total depends on tax. Never interpret it as free.
3. A 402 is a request for payment. Before an authorized wallet supplies a [Stripe Shared Payment Token](https://docs.stripe.com/payments/machine/mpp), verify the realm, recipient, purchase ID, currency, expiry and total against the approval. The [challenge inspector](../mpp/README.md) stops before payment.
4. If a response goes missing, check the original purchase. A pending response is insufficient proof. Look for a credited result, a matching payment receipt and the expected balance change. Do not create a replacement purchase to recover a receipt.

Keep payment tokens, approvals and job credentials out of URLs, logs and prompts. The [public documentation MCP](plugins.md) can calculate estimates and explain each step. It has no authority to pay.

[Protocol overview](https://mpp.dev/overview) · [Primitive payment procedure](https://primitivesystems.dev/docs/machine-payments) · [Next.js private CSV example](../nextjs/README.md)
