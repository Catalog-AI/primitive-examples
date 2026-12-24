# Generate an Orval client for an invoice worker

A lost reply leaves you unsure which amounts were saved. Use an
[Orval fetch client](https://orval.dev/docs/guides/fetch/) to check the
original invoice without resubmitting it. A GET by ID alone can return
an older invoice.

## Try it locally

Start at the repository root in Bash or Zsh on macOS or Linux. Use Node 24.24.0+
on 24.x or 26.15.1+ on 26.x and npm 11. Review the [config](orval.config.mjs)
and [demo](orval-demo.mts) first. Use one reviewed checkout for the contract
and the [worker CLI](../first-worker.mjs). Its [handler](../invoice-job/route.mjs)
must support `POST /invoices/requests/confirm`. Use the handler generated
by first-worker 0.12.0 for this example.

These commands download the client tools into a fresh directory with install
scripts disabled, then run Orval and TypeScript there.

```sh
repo="$PWD" &&
  demo=$(mktemp -d "${TMPDIR:-/tmp}/orval-invoice.XXXXXXXX") &&
  cp examples/invoice-openapi/{openapi.json,orval.config.mjs,orval-demo.mts} "$demo/" &&
  cd "$demo" &&
  printf '%s\n' '{"private":true,"type":"module"}' > package.json &&
  npm install --workspaces=false --ignore-scripts --no-audit --no-fund --save-exact \
    orval@8.55.0 typescript@7.1.2 @types/node@24.19.5 &&
  ./node_modules/.bin/orval --config ./orval.config.mjs &&
  ./node_modules/.bin/tsc --noEmit --strict --target es2023 --module nodenext \
    --types node --allowImportingTsExtensions orval-demo.mts
```

Stop on error. Review the generated `invoice.ts`. In the same shell and
directory, run the demo. It creates a fresh temporary queue each time and
removes it on exit.

```sh
node orval-demo.mts "$repo"
```

Expect `Lost reply recovered. Conflict stopped before GET. Alice 250 cents, Bob 7 cents.`

The demo discards Alice's 202 after the handler saves her invoice. It checks
that reordered amounts and a different account both stop before GET. Only
one save reaches the handler for Alice. Bob then saves a different invoice
under the same ID in his own account. Each client sends requests directly
to the handler. A separate process runs the worker. The demo runs offline.

## In your app

Use `saveAndRead` when you intend to create a job. Keep the account, ID
and ordered amounts. A save can return 202 even after the worker finishes.

If the save reply is lost or returns 503, call `confirmAndRead` with that
original input under the same account. It checks the 200 response,
`Location` and `statusUrl`. A pending job needs no immediate GET. If it
succeeded, GET retrieves the result.

Stop on 409. A confirmation 503, missing route or unexpected reply leaves
the save unconfirmed. Check the original account and queue. Repeating the
submission could create a job.

After confirmation, poll with `getInvoice`. A 202 means pending, a 200
carries the result and a 503 leaves it unknown. Wait between checks and
set a deadline.

Verify each request on the server and derive the owner from the signed-in
session. Keep the app and worker on the same persistent disk. See the
[contract limits](README.md#use-the-contract) before accepting real input.
TypeScript alone cannot enforce them.
