# Finish an invoice after stopping Vike

Save an invoice request, stop Vike and finish the invoice in another Node process. Restart Vike and retry the request to see whether you get the original result. The calculation is deliberately small. Use this pattern when the real work can outlast an HTTP request.

Start with a [Vike app with Hono](https://vike.dev/server) on one machine. For a new app, pick **Hono** under **Server** in [Vike’s starter](https://vike.dev/new). Use Bash or Zsh, npm 11 and Node 24.24.0+ on 24.x or 26.15.1+ on 26.x. Keep the dev server on loopback and use synthetic data only.

## Set up the worker

Pick a new private folder outside Vite's workspace and static files. The following command uses `$HOME/vike-invoice-demo`. Stop if it already exists.

```sh
(
  umask 077
  mkdir "$HOME/vike-invoice-demo" &&
  cd "$HOME/vike-invoice-demo" &&
  npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.10.0 --init --example
)
```

Review the generated `invoice-worker/route.mjs`, `report.mts` and `first-job/` before running them. The API and worker share a SQLite file on this disk. No account or database server is required.

## Connect the Vike server

In your existing `+server.ts`, add these imports at the top and the routes **after** `vike(app)`, before any catch-all. Keep your current server export. Use the default root URL with no base prefix. The example uses Vike 0.5.1, Vite 8.4.5, Hono 5.0.5 and `@vikejs/hono` 0.4.4 on Node 24.24.0.

```ts
import { createRequire } from 'node:module'
import { join } from 'node:path'

// After vike(app)
const dir = process.env.INVOICE_DEMO_DIR
if (process.env.NODE_ENV === 'development' && dir) {
  const { handleInvoiceRequest } = createRequire(import.meta.url)(join(dir, 'route.mjs'))

  app.on(['POST', 'GET'], ['/invoices', '/invoices/:id'], (c) => {
    const request = c.req.raw
    if (request.headers.has('origin') || request.headers.get('x-local-demo') !== '1') {
      return new Response(null, { status: 403 })
    }
    return handleInvoiceRequest(request, 'local-demo')
  })
}
```

The handler reads the raw request body once. Keep it ahead of any code that consumes the body. Loading the file from disk preserves the relative paths to the worker files. Starting a polling loop in `+server.ts` would tie its lifetime to the server and its [hot reloads](https://vike.dev/server#hmr).

In terminal one, start Vike from your app root.

```sh
NODE_ENV=development INVOICE_DEMO_DIR="$HOME/vike-invoice-demo/invoice-worker" npm run dev
```

## Save, stop and recover

In terminal two, substitute the local origin Vike printed if it differs from `http://127.0.0.1:5173`. Keep this shell open. Use curl for the exercise. Browser requests that include an `Origin` header are rejected.

```sh
url=http://127.0.0.1:5173/invoices
save_invoice() {
  curl -i -H 'X-Local-Demo: 1' -H 'Content-Type: application/json' \
    -d '{"id":"november","cents":[50,75,125]}' "$url"
}
save_invoice
```

Wait for HTTP 202 and `Location: /invoices/november`. If the reply was lost or the save returned 503, repeat `save_invoice` unchanged. A 409 means this ID already belongs to different work. Stop and check the original request.

Try the status URL while the worker is still stopped. Expect HTTP 202 and `{"status":"pending"}`.

```sh
curl -i -H 'X-Local-Demo: 1' "$url/november"
```

Stop Vike with Ctrl+C in terminal one. In terminal two, finish the invoice while Vike is down.

```sh
cd "$HOME/vike-invoice-demo/invoice-worker" &&
node first-job/worker.mjs work-next &&
node first-job/worker.mjs summary
```

Expect `{"pending":0,"completed":1}`. Restart Vike with the original command in terminal one, then retry from terminal two.

```sh
save_invoice
curl -i -H 'X-Local-Demo: 1' "$url/november"
node first-job/worker.mjs summary
```

The repeated POST acknowledges the same job with 202. GET returns 200 and `{"status":"succeeded","result":{"count":3,"total":250}}`. The queue still has one completed job. A pending GET returns 202. A 503 leaves the result unknown.

## Before using your own data

Remove the demo routes when you finish. The header just marks a local exercise. Everyone shares one demo owner. Authenticate both routes, derive the owner from the verified session and authorize access to each result. Use private persistent storage shared by both processes. A disposable serverless disk can lose the queue.

For continuous pickup, run `node first-job/worker.mjs serve` separately from the `invoice-worker/` directory. The default limit is 30 seconds per job including startup. For a 15-minute calculation, allow for startup with `node first-job/worker.mjs serve --timeout-ms 1200000`. If the loop exits on a timeout, check the saved status before restarting. A crash can repeat work, so make side effects safe to repeat.
