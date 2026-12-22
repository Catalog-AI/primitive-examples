# Check a Primitive Systems MPP refill without paying

A project key cannot spend money. Machine Payments Protocol (MPP) is for an owner-approved purchase of 50,000 compute seconds from Catalog, the merchant for Primitive Systems. Each block costs $5 plus applicable US sales tax. The owner must have a US business workspace and approve the final total in Billing. A hold on compute balance is separate from buying credit.

## Where does the challenge come from?

The paid endpoint is **`POST https://primitivesystems.dev/mpp/credits`**. An empty request with the owner's fresh `X-Primitive-Quote` and no payment credential returns a 402 challenge in `WWW-Authenticate`. Without a quote the POST returns 403. A public GET at this URL only describes the offer.

## Check current availability

[Check a card offer for TypeScript compute](../docs/machine-payments.md) using two anonymous GETs with [check-compute.ts](check-compute.ts). This read-only example needs no package install.

Use a clean shell without quote variables. The status endpoint is public.

```sh
curl -qfsS --max-time 12 https://primitivesystems.dev/mpp/credits
```

Check `enabled` and `livemode`. If disabled, stop and check Billing. A public metadata page or a listing in a directory cannot prove a purchase.

## Reproduce the checks offline

Use Node 24.20+ on the 24.x line. Start in the repository root. The [discovery tests](check-compute.test.mjs) need no packages or network.

```sh
node --test mpp/check-compute.test.mjs
```

To check the separate challenge inspector, use npm 11. Review the [script](inspect.mjs), [tests](test.mjs) and lockfile. Only the dependency install needs network access.

```sh
cd mpp &&
test -f ./inspect.mjs &&
test -f ./package-lock.json &&
test "$(npm prefix)" = "$(pwd -P)" &&
npm ci --ignore-scripts --no-audit --no-fund &&
npm test
```

The tests use synthetic data and the official `mppx` parser. They reject a different recipient, substituted order, stale offer, test-mode challenge and altered price. They need no account or wallet.

## Inspect an existing approval

If the owner already approved a refill, use a trusted process with these environment variables supplied by a secret manager. Never paste the secret into a chat, command line, URL or log.

| Variable | Where to find it |
| --- | --- |
| `PRIMITIVE_QUOTE` | Single-use approval from the intended workspace in Billing |
| `PRIMITIVE_PURCHASE` | Separate purchase ID from the owner's review screen |
| `PRIMITIVE_TOTAL_CENTS` | Exact USD total the owner approved, expressed as integer cents |

Run `node inspect.mjs` from this directory. With no variables it checks public availability. With all three, it uses an empty POST with `X-Primitive-Quote` and no Authorization. It checks the returned 402 challenge and the purchase summary against the original approval and expected Stripe profile, then stops. A 402 is a request for payment. Receiving one leaves the balance unchanged. The script never asks for a payment token.

For an authorized purchase, follow the [payment guide](https://primitivesystems.dev/docs/machine-payments). After an interrupted payment, use GET with the original quote. Keep the same purchase ID. Verify a credited response, matching receipt and one new entry in Billing before treating it as paid. A 202 is still pending. Never start a second payment to fix an uncertain first one.
