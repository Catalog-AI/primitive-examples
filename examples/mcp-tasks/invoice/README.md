# Let an assistant check a job without submitting one

Your API can save invoices and report progress. Your coding assistant only
needs the progress. [`status.ts`](status.ts) is a stdio MCP server that maps one
read from the [OpenAPI schema](../../invoice-openapi/openapi.json) to one tool.

| OpenAPI | MCP |
| --- | --- |
| `confirmInvoice`, `POST /invoices/requests/confirm` | `read_demo_invoice_status`, called with `{}` |
| Valid `200` | `pending` or `succeeded`, without amounts or a result |
| Any other reply | `isError` with `Invoice status unknown.` |
| `submitInvoice`, `getInvoice` | No tool |

This `POST` only reads. It compares the owner, ID and amounts with the saved
job. `getInvoice` checks only the owner and ID, so it can report an older job
that had different amounts.

The server always checks the synthetic invoice `november` for `demo-owner`
with amounts `[50, 75, 125]`. The assistant cannot change any of these
through the tool.

## Run the check

Use Node 24.24.0+ on 24.x and npm 11. Run these from the repository root.

```sh
cd examples/mcp-tasks &&
npm ci --ignore-scripts --workspaces=false &&
node --test invoice/status.test.ts
```

Expect three passing tests. [They](status.test.ts) use real stdio clients. Two run
the generated route to check reconnects, a missing invoice, another owner and an
older job with different amounts. The third checks the OpenAPI operation and uses
a stub route to send malformed replies. Only installation needs the internet. No
model or token is needed.

## Try it with your own client

Stay in `examples/mcp-tasks`. Start with a fresh checkout and generate the
worker once. It must come from first-worker 0.12.0 or later. Stop if setup fails
or the directory already exists.

```sh
(cd invoice && node ../../first-worker.mjs --init --example)
```

Read the generated code in `invoice/invoice-worker/` before running it,
especially `route.mjs` and `first-job/worker.mjs`. The MCP server loads that
`route.mjs` from beside `status.ts`.

Now submit the synthetic invoice yourself. Keep the amounts unchanged, or the
tool will report unknown. This calls the route in process, so nothing is sent to
`demo.invalid`.

```sh
node --input-type=module <<'JS'
import assert from "node:assert/strict";
import { handleInvoiceRequest } from "./invoice/invoice-worker/route.mjs";

const response = await handleInvoiceRequest(
  new Request("http://demo.invalid/invoices", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: "november", cents: [50, 75, 125] }),
  }),
  "demo-owner",
);
assert.equal(response.status, 202);
assert.equal(response.headers.get("location"), "/invoices/november");
assert.deepEqual(await response.json(), { statusUrl: "/invoices/november" });
console.log("Confirmed /invoices/november");
JS
```

If the submission reply is lost or you see `503`, check the same invoice with
the tool below before trying another submission. Stop on `409`.

Print the command and absolute argument for your local stdio client.

```sh
node -p 'JSON.stringify({ command: process.execPath, args: [require("node:path").resolve("invoice/status.ts")] }, null, 2)'
```

1. Launch the server from your client with those values. Call
   `read_demo_invoice_status` with `{}` and expect `pending`.
2. Close the client and its server. The saved job stays on disk.
3. If you approve running the invoice you confirmed above, start the worker
   yourself. This demo queue should hold only that job.

   ```sh
   node invoice/invoice-worker/first-job/worker.mjs work-next
   ```

4. Reconnect and call the tool again. Expect `succeeded`.

If it stays `pending`, check the worker's output. A job that throws also
reads as pending.

## What the status tells you

`pending` and `succeeded` mean a saved job matches this owner, ID and exact
amounts. Neither says who submitted it, and `pending` does not authorize the
worker to run.

An unknown reply can mean a missing job, different amounts under the same ID,
an unreadable queue or an invalid response. Check the original input and
queue, then call the tool again. Stop if the match is still uncertain.

Repeating a submission can create work if the original never arrived. Only
repeat it if you still want that exact job to run. A `202` acknowledges the
job. On `409`, stop and check the input. A `503` leaves the save uncertain.

Workers generated before 0.12.0 have no confirmation endpoint, so this tool
reports unknown for them. Do not fall back to `getInvoice`, which cannot compare
amounts.

These limits apply only to this MCP tool. An assistant with shell access
could still run the commands above.

## Use it with real accounts

Replace `demo-owner` with the account ID your server has verified, and pass it to
the route on every read. Never accept it as a tool argument. Load the ID and
amounts from your own record of that account's request. A local stdio process
can serve one signed-in user. A shared server must authenticate each request
and look up the owner each time, so an expired or switched login cannot keep
reading the previous account's jobs.
