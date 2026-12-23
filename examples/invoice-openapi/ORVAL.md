# Generate an Orval client for an invoice worker

A POST can return 202 even after a worker has finished. Keep the HTTP status in
your [Orval fetch client](https://orval.dev/docs/guides/fetch/) so you can tell
a pending GET (202) from a completed one (200).

## Try it locally

Start at the repository root in Bash or Zsh on macOS or Linux. Use Node 24.24.0+
on 24.x or 26.15.1+ on 26.x and npm 11. Review the [config](orval.config.mjs)
and [demo](orval-demo.mts) first. These commands download packages into a fresh
directory with install scripts disabled, then run Orval and TypeScript there.

```sh
demo=$(mktemp -d "${TMPDIR:-/tmp}/orval-invoice.XXXXXXXX") &&
  cp examples/invoice-openapi/{openapi.json,orval.config.mjs,orval-demo.mts} "$demo/" &&
  cd "$demo" &&
  printf '%s\n' '{"private":true,"type":"module"}' > package.json &&
  npm install --workspaces=false --ignore-scripts --no-audit --no-fund --save-exact \
    orval@8.55.0 typescript@7.1.2 @types/node@24.19.5 @primitivesystemsdev/first-worker@0.8.1 &&
  ./node_modules/.bin/orval --config ./orval.config.mjs &&
  ./node_modules/.bin/tsc --noEmit --strict --target es2023 --module nodenext \
    --types node --allowImportingTsExtensions orval-demo.mts
```

Stop on error. Review the generated `invoice.ts`. In the same directory, run
the demo. It creates a fresh temporary queue each time and removes it on exit.

```sh
node orval-demo.mts
```

Expect `Lost reply recovered. Conflict stopped before GET. Alice 250 cents, Bob 7 cents.`

The generated client sends Web requests directly to the [invoice handler](../invoice-job/route.mjs).
Each client has its own fetch function. The worker runs in another process.
The demo needs no network, credentials or server.

## In your app

Use `saveAndRead` to check one invoice. If the POST reply is lost or returns
503, retry with the same owner, ID and amounts in order. Stop on 409. Reading
that ID could return an older invoice. After a confirmed 202, use `getInvoice`
to check later. Wait between checks and set a deadline. A GET 503 leaves the
result unknown.

The sample owners stand in for server-side authentication. Verify both requests
and derive the owner from the signed-in session. Keep the app and worker on the
same persistent disk. See the [contract limits](README.md#use-the-contract)
before accepting real input. TypeScript alone cannot enforce them.
