# Check an invoice receipt and result with Orval and Zod

A GET can succeed with **202 pending** or **200 succeeded**. With this contract
and Orval 8.55.0, enabling fetch runtime validation checked the POST receipt
but let a GET return the string `"250"` where TypeScript promised a number.
Generate [Zod schemas](https://orval.dev/docs/guides/zod/) for each HTTP
status alongside the [fetch client](ORVAL.md). The
[adapter](checked-invoice.mts) checks the reply before returning a result.

## Try it locally

From the repository root, use Bash or Zsh on macOS or Linux, npm 11 and Node
24.24.0+ on 24.x or 26.15.1+ on 26.x. Review the [config](orval-zod.config.mjs)
and [test](checked-invoice.test.mts) first. This installs packages in a new
temporary directory and runs the generators with install scripts disabled.

```sh
demo=$(mktemp -d "${TMPDIR:-/tmp}/invoice-zod.XXXXXXXX") &&
  cp examples/invoice-openapi/{openapi.json,orval.config.mjs,orval-zod.config.mjs,checked-invoice.mts,checked-invoice.test.mts} "$demo/" &&
  cd "$demo" &&
  printf '%s\n' '{"private":true,"type":"module"}' > package.json &&
  npm install --workspaces=false --ignore-scripts --no-audit --no-fund --save-exact \
    orval@8.55.0 zod@4.6.7 typescript@7.1.2 @types/node@24.19.5 @primitivesystemsdev/first-worker@0.12.0 &&
  ./node_modules/.bin/orval --config ./orval-zod.config.mjs &&
  ./node_modules/.bin/tsc --noEmit --strict --target es2023 --module nodenext \
    --types node --allowImportingTsExtensions checked-invoice.test.mts &&
  node --test checked-invoice.test.mts
```

Expect four passing tests. The first sends local requests directly to the
generated handler and discards a 202 after the invoice is saved. A fresh
client confirms the saved invoice without submitting again. A separate worker
finishes one job for 250 cents. Another client recovers the result. The other
tests inject bad replies. No server or account is needed. The test removes its
queue when it finishes.

## In your app

Call `const job = await submitChecked(client, draft)` with the generated client
and a draft like `{ id: "november", cents: [50, 75, 125] }`. Save the original
draft privately before you submit. After a lost reply or restart, call
`confirmChecked(client, draft)` with the same draft and account. It makes one
check and never submits. Both functions return the same statuses.

- Only `accepted` gives you `await job.read()`. Both the receipt and `Location`
  must match the requested invoice. Each call makes one GET. Wait between
  checks for `pending` or `unknown` and set a deadline.
- `unconfirmed` does not mean the invoice is missing. Check again, or call
  `submitChecked` with the same ID and amounts **in order** if you still want it
  saved. A repeat finds the existing job or saves a new one.
- Stop on `conflict`. Two drafts can have the same total and count but
  different inputs.
- Display a result only for `succeeded`. Treat `invalid-response` or `mismatch`
  as errors. Never show a cached total in their place.

Use a same-origin client or expose `Location` to your trusted web origin.
Authenticate every request on the server. On account changes, discard the
client and ignore any outstanding reads. Validation cannot establish ownership.
Keep the worker and API on one persistent disk and check the
[contract limits](README.md#use-the-contract).
