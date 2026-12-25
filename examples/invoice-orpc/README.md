# Retry an oRPC read after losing a background job receipt

You click **Calculate invoice**. The server saves the invoice, but the tab closes before
the reply arrives. When you reopen the page, the first status check also
loses its reply. Which call should oRPC repeat?

Run the [test](invoice.test.mts) and count the requests. The client sends
one `submit` and two `check` calls before the worker even starts. The worker
then saves a total of 250 cents. Reversing the three amounts keeps the same
total, but the server refuses to return it for the edited invoice.

## Run it locally

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x and npm 11. From this directory,
review the [locked packages](package-lock.json) and [test runner](check.mjs)
before installing and running them.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

Expect five passing tests. The runner generates a Primitive invoice worker
in a temporary directory, checks the TypeScript, runs the tests and removes
the directory. It uses a separate Node process and a real SQLite queue.
The oRPC v1 [Fetch adapter](https://v1.orpc.dev/docs/adapters/http) runs
in process with synthetic data. No listener or account is needed.

## Recover the original request

Save the approved revision ID and its ordered list of whole-cent strings
before calling `submit`. Keep that snapshot when the user edits the form.
On a lost reply, restore it under the same account and call only `check`.

```ts
import { safe } from "@orpc/client";
import { invoiceClient } from "./client.mts";

const api = invoiceClient(new URL("/rpc", location.origin).href);
const original = { id: "november", cents: ["50", "75", "125"] };
const reply = await safe(api.check(original));

if (reply.isSuccess) {
  if (reply.data.status === "succeeded") console.log(reply.data.result);
  else console.log("Saved. Check again later.");
} else if (reply.isDefined && reply.error.code === "CONFLICT") {
  console.log("Stop. Verify the original amounts and worker version.");
} else {
  console.log("Unconfirmed. Check the account and original queue.");
}
```

The [client](client.mts) uses the [oRPC retry plugin](https://v1.orpc.dev/docs/plugins/client-retry)
to retry only `check`, once after 250 ms, when Fetch throws a `TypeError`
before returning a response. It copies the input before sending. Server
errors, including `RECEIPT_UNKNOWN` (503), stop immediately. A missing
request and an unreadable queue look the same. Neither authorizes a new save.
Keep automatic mutation retries off in any outer client too.

## Connect a Node app

Keep quick sums inline. Use this pattern for a longer, repeatable calculation
when the app and worker can share private persistent disk on one machine.
The server must be able to start child processes.

For a new queue only, after installation, run this once in this directory.
Keep the printed path. Never repeat setup to check a save.

```sh
npm exec --offline --ignore-scripts -- primitive-first-worker --init --example &&
pwd -P
```

Review `invoice-worker/report.mts`, `invoice-worker/first-job/job.json` and
the generated worker before running it. This command picks up **all** pending
jobs in this queue.

```sh
node invoice-worker/first-job/worker.mjs serve --timeout-ms 120000
```

Mount [handle(request, owner)](router.mts) at `/rpc`. Derive a stable owner
from the server session and pass `null` when signed out. Enforce your app's
permissions, revision approval, origin checks and rate limits. Both calls use
JSON POST so amounts stay out of URLs. Only `submit` saves work. Its reply
acknowledges the ID and current status. Every `check` compares the original
input with the saved request before reading a result.

Pass a session's `AbortSignal` as the second argument to each call. Abort it
on sign-out, discard late replies and create a fresh client for the next
session. Keep the original worker folder and disk. Another queue could
contain the same ID and amounts.
