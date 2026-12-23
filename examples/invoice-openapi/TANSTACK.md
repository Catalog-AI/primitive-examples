# Keep invoice status separate when accounts change

Already using TanStack Query v5 and openapi-fetch? [This example](query.mts)
gives each invoice its own observer. Even with `keepPreviousData` enabled, a
new account starts with an empty view. The openapi-typescript maintainers
[have stopped updates](https://github.com/openapi-ts/openapi-typescript/blob/7e922d10e2972f101bae2e9bf6128a1b4a1a7157/README.md).
If you use another client, keep it and follow [the contract](README.md#use-the-contract).

## Run the account switch

Start at the repository root in Bash or Zsh on macOS or Linux with npm 11
and Node 24.24.0+ on 24.x or 26.15.1+ on 26.x. Review the [demo](query.demo.mts)
and [worker generator](../first-worker.mjs). npm downloads packages in a fresh
folder. The demo uses a temporary SQLite queue and calls the handler locally.

```sh
demo=$(mktemp -d "${TMPDIR:-/tmp}/invoice-query.XXXXXXXX") &&
  cp examples/invoice-openapi/{openapi.json,query.mts,query.demo.mts} "$demo/" &&
  node_cli="$PWD/examples/first-worker.mjs" &&
  cd "$demo" &&
  printf '%s\n' '{"private":true,"type":"module"}' > package.json &&
  npm install --workspaces=false --ignore-scripts --no-audit --no-fund --save-exact \
    @tanstack/query-core@5.108.9 openapi-fetch@0.17.0 openapi-typescript@7.13.0 \
    typescript@5.9.3 @types/node@24.19.5 &&
  ./node_modules/.bin/openapi-typescript openapi.json -o invoice.d.ts &&
  ./node_modules/.bin/tsc --noEmit --strict --allowImportingTsExtensions --skipLibCheck \
    --module nodenext --target es2024 --lib es2024 --types node query.demo.mts &&
  node query.demo.mts "$node_cli"
```

Expect `Alice 250 cents. Conflict stopped. Bob 7 cents. Cache empty.`
Alice loses a POST reply. A worker finishes her job in another process.
Later, her GET arrives after Bob opens the same ID. Bob sees only his own job.

## Wire up three actions

Call `invoiceView(cache, api, input, show)` with your QueryClient and typed
openapi-fetch client. Have `show(undefined)` clear the previous result immediately.

- **Save** calls `send()`. A confirmed POST starts one GET. After `unconfirmed`,
  let the same user retry with `send()`. It reuses the original input even after
  form edits. Stop on `conflict` or `rejected`.
- **Check status** calls `refresh()` after `pending` or `unavailable`. Overlapping
  clicks share one GET. No timer polls in the background.
- **Leave** calls `close()` before switching accounts, changing the invoice or
  unmounting. It aborts requests, removes this cache entry and clears the view.
  A job already accepted can still finish.

Use a client that honors AbortSignal. Keep these queries out of persisted or
shared caches. Authenticate both routes on your server. The cache key grants
no access. See [the handler guide](../invoice-job/route.md) for owner checks
and persistent storage.
