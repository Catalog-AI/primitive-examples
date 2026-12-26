# Recover a background invoice with a Kubb client

A worker can accept an invoice now and return the total later. The same GET returns `202` while the invoice is pending and `200` when it's ready. Kubb narrows the returned body by HTTP status. Only the completed branch can read `data.result`.

In this [client](kubb-demo.mts), a custom transport calls the local handler and drops the first submission reply. On restart, confirm the original amounts before reading by ID. An ID alone might belong to a different invoice.

## Generate the client

Start at the repository root with Bash or Zsh, npm 11 and Node 24.24+ on 24.x. Review the [contract](openapi.json), [configuration](kubb.config.ts) and [local handler](../invoice-job/route.mjs). Only dependency setup needs package downloads.

```sh
repo="$PWD" &&
  demo="$(mktemp -d "${TMPDIR:-/tmp}/invoice.XXXXXXXX")" &&
  cp examples/invoice-openapi/{openapi.json,kubb.config.ts,kubb-demo.mts} "$demo/" &&
  cd "$demo" &&
  node "$repo/examples/first-worker.mjs" --init --example &&
  printf '%s\n' '{"private":true,"type":"module"}' > package.json &&
  npm install --workspaces=false --ignore-scripts --no-audit --no-fund --save-exact \
    kubb@5.43.0 @kubb/adapter-oas@5.43.0 @kubb/plugin-ts@6.0.15 @kubb/plugin-fetch@6.10.1 \
    typescript@5.9.3 @types/node@24.19.5 tsx@4.20.6 &&
  KUBB_DISABLE_TELEMETRY=1 ./node_modules/.bin/kubb generate --config kubb.config.ts &&
  ./node_modules/.bin/tsc --noEmit --strict --module preserve --moduleResolution bundler \
    --target es2023 --allowImportingTsExtensions --skipLibCheck kubb.config.ts kubb-demo.mts
```

## Lose the reply

In that fresh directory, submit once.

```sh
node --import tsx kubb-demo.mts submit
```

Expect a simulated lost reply and `202 pending`. Check the same input from a new process. Then run this demo's only job and check again.

```sh
node --import tsx kubb-demo.mts &&
  (cd invoice-worker && node first-job/worker.mjs work-next) &&
  node --import tsx kubb-demo.mts
```

Expect `202 pending`, then `200 succeeded: 3 amounts, 250 cents`. Every check calls the read-only confirmation POST before GET. The transport disables retries. Stop on conflict or an unconfirmed save. Don't submit again to find out what happened.

The account is fixed for this local demo. In an app, authenticate all three operations and keep the exact original input with its owner. The [Fetch plugin](https://kubb.dev/extensions/kubb-labs/plugin-fetch) generates the runtime. Its types alone cannot verify a response at runtime.
