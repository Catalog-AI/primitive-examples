# Move a Shopify price check out of the webhook request

Shopify gives an app [five seconds to answer an Events delivery](https://shopify.dev/docs/apps/build/events/troubleshoot).
The [React Router app template](https://github.com/Shopify/shopify-app-template-react-router/blob/df65c99bdf385f3e091da6a01bc5b2c79997ff4e/shopify.app.toml#L37-L61)
already requests the price and compare-at price when either changes on a
variant of an active product.
Save a small job before returning HTTP 200. A separate Node process can finish
the calculation even after the request handler exits.

The [sample calculation](audit.mts) tries every subset of four hypothetical
discounts. It counts combinations that leave the price below half the higher
of the two supplied prices. It compares exact decimals, without rounding
between offers. This is a local model. It makes no claims about checkout
rules. Four offers are cheap to check inline. Twenty would mean 1,048,576
combinations per delivery.

## Try a lost reply offline

Use macOS or Linux and Node 24.24+ on 24.x or 26.15.1+ on 26.x. From the
repository root, run this with Bash or Zsh.

```sh
node --test examples/shopify-price-event/check.mjs
```

[Three tests](check.mjs) use a fresh private directory, synthetic delivery
metadata and a local SQLite worker. No shop, keys, server or install needed.
The test drops a receipt after the save, starts another receiver and checks
that only one job is waiting. It also finishes an older update out of order.

To see the process boundary yourself, review [the function](audit.mts) and
[local client](demo.mts), then start from the repository root.

```sh
generator="$PWD/examples/first-worker.mjs"
demo=$(mktemp -d) &&
  cp examples/shopify-price-event/{audit,price-action,sample,demo}.mts "$demo/" &&
  cd "$demo" &&
  node "$generator" --init --from './audit.mts#audit' &&
  node demo.mts &&
  node demo.mts
```

Both invocations print `HTTP 200` and exit. The worker has yet to run.
In the same folder, start the foreground worker.

```sh
node first-job/worker.mjs serve
```

After `Completed 1.`, press Ctrl-C. Now run

```sh
node demo.mts &&
  node first-job/worker.mjs work-next
```

Expect `HTTP 200`, `2 of 16 combinations below half.` and
`{"status":"idle"}`. The local client reads the saved result after the
action returns. The web route returns an empty response.

## Connect the React Router route

The example matches the template’s [product-price-change Events route](https://github.com/Shopify/shopify-app-template-react-router/blob/df65c99bdf385f3e091da6a01bc5b2c79997ff4e/app/routes/webhooks.products.update.tsx).
It expects that subscription's [query result and variables](https://shopify.dev/docs/apps/build/events/delivery-structure), including product and variant IDs.
Classic `products/update` payloads and large-payload URLs need different
handlers.

The local integration check used Shopify’s `testConfig()` and an
in-memory shop session with `@shopify/shopify-app-react-router@4.0.7` and
`@shopify/shopify-api@15.2.0`. Sending the same synthetic delivery through
the compiled action twice returned 200 both times and saved one job. Changing
the price under that delivery ID returned 409. The test used no live store.

1. Use one persistent Node host with a private disk shared by the app and
   worker. Place `audit.mts` and a freshly generated `first-job/` together in
   a private directory outside the app build and any served paths. Generate it
   as above without running the demo. Keep it across restarts. Ephemeral
   functions, edge runtimes and separate machines with local disks cannot
   share this queue.
2. Copy [price-action.mts](price-action.mts) to `app/price-action.server.ts`.
   Use [the action](webhooks.products.update.tsx.example) in
   `app/routes/webhooks.products.update.tsx` for a single installed test shop.
   Keep the template's `authenticate.webhook`. The stand-in in `demo.mts`
   is only for the offline exercise.
3. Set `PRICE_WORKER_DIR` on the server to that private absolute directory,
   `PRICE_APP_LABEL` to a stable nonsecret name unique to this app and
   environment, and `PRICE_SHOP` to the exact installed shop domain. Run
   `node first-job/worker.mjs serve` from the private directory under separate
   supervision. The route imports only the client. The worker never loads the
   shop session, calls the Admin API or edits a product.

## What a retry means

The action checks the [authenticated context](https://shopify.dev/docs/api/shopify-app-react-router/latest/authenticate/webhook),
including the subscribed handle, expected shop and matching session. It uses
the SDK’s [delivery ID](https://shopify.dev/docs/apps/build/events/verify-deliveries#ignoring-duplicates)
for deduplication within that app, shop and subscription. The Events HMAC
covers the raw body. Never use a delivery ID to authorize a request. The
saved input contains an item digest and the two price fields. Keep the
database private.

- **Same delivery, same inputs** returns 200 once the save is confirmed.
  If the save is unconfirmed, the action returns 503. Retry unchanged.
- **Same delivery, different item or prices** returns 409 and preserves the
  first report. Investigate the mismatch.
- **New delivery, even at the same price** gets a new job. Each report is a
  snapshot. Late arrivals cannot replace another report. Never infer the
  current price from completion order.

The local model accepts nonnegative decimal strings with up to 12 whole
digits and four fractional digits. Use `null` when there is no
compare-at price. Unsupported payloads return 422. The action reserves part of the
response window for sending the reply, but authentication and storage can
still time out. Before real traffic, measure response times and plan for
failures, reconciliation, queue growth and retention. Keep calculations
safe to repeat after interruption.
