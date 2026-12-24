# Let an assistant check a job without submitting one

Your API can save invoices and report progress. Your coding assistant only
needs the progress. [`status.ts`](status.ts) is a stdio MCP server that maps one
read from the [OpenAPI schema](../../invoice-openapi/openapi.json) to one tool.

| OpenAPI | MCP |
| --- | --- |
| `getInvoice`, fixed to `GET /invoices/november` | `read_demo_invoice_status`, called with `{}` |
| Valid `202` | `pending` |
| Valid `200` | `succeeded`, without the count or total |
| Other route replies | `isError` with `Invoice status unknown.` |
| `submitInvoice` | No tool |

The server sets the synthetic owner, `demo-owner`. The assistant cannot choose
an owner or invoice through this tool.

## Run the check

Use Node 24.24.0+ on 24.x and npm 11. Run these from the repository root.

```sh
cd examples/mcp-tasks &&
npm ci --ignore-scripts --workspaces=false &&
node --test invoice/status.test.ts
```

Expect two passing tests. [They](status.test.ts) check the OpenAPI responses,
then use real stdio clients to disconnect, reconnect, try another owner and send
invalid input. Only installation needs the internet. No model or token is needed.

## Try it with your own client

Stay in `examples/mcp-tasks`. Start with a fresh checkout and generate the
worker once. Stop if setup fails or the directory already exists.

```sh
(cd invoice && node ../../first-worker.mjs --init --example)
```

Read the generated code in `invoice/invoice-worker/` before running it,
especially `route.mjs` and `first-job/worker.mjs`. The MCP server loads that
`route.mjs` from beside `status.ts`.

Now submit the known invoice yourself. This calls the route in process, so
nothing is sent to `demo.invalid`.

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

Continue only if it prints `Confirmed /invoices/november`. If the assertion
shows `503`, wait before repeating the identical request. Stop on a `409` or
if the second attempt also fails.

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

A `pending` status by itself does not authorize the worker to run. Confirm the
`202` from your own POST before relying on a status. An earlier request could
have saved a different amount under the same ID.

These limits apply only to this MCP tool. An assistant with shell access
could still run the commands above.

## Use it with real accounts

Replace `demo-owner` with the account ID your server has verified, and pass it to
the route on every read. Never accept it as a tool argument. A local stdio process
can serve one signed-in user. A shared server must authenticate each request
and look up the owner each time, so an expired or switched login cannot keep
reading the previous account's jobs.
