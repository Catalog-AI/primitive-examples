# Return HTTP 202 from a Node server and read the saved invoice later

A POST saves the amounts in SQLite. A separate process adds them up. The caller can
leave and come back for the result with a GET. The sum is deliberately small so you
can check it by hand. In a real app, keep a sum this small in the request.

[server.mjs](server.mjs) connects Node’s `IncomingMessage` and `ServerResponse` to
the [generated invoice route](../invoice-job/route.mjs). It uses Node’s built-in
HTTP server and a UNIX socket in a private directory. It opens no TCP port.

Use macOS or Linux, Node 24.24+ on 24.x or 26.15.1+ on 26.x, and curl. From the
repository root you can run the entire [HTTP test](test.mjs) without installing packages.
It generates a disposable worker and leaves existing queues alone.

```sh
node --test examples/invoice-http/test.mjs
```

Got a 504? [Reproduce a gateway timeout](gateway-timeout.md) before and after the server accepts the invoice. Both replies look the same. [Try it with real NGINX](gateway-timeout.md#try-a-real-nginx-timeout).

## Try it with curl

From the repository root, create a private demo directory and copy the server into it.

```sh
demo=$(mktemp -d) &&
cp examples/invoice-http/server.mjs "$demo/" &&
node_cli="$PWD/examples/first-worker.mjs" &&
cd "$demo" &&
node "$node_cli" --init --example &&
pwd
```

If you only copied `server.mjs`, put it in a new private directory. From there,
with npm 11 and permission to download the package, run
`npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.8.1 --init --example`
instead of the checkout commands.

After setup succeeds, stay beside `server.mjs`. Review `invoice-worker/report.mts`
and `invoice-worker/first-job/job.json` before running the worker. Use synthetic data.
Start the server in this terminal.

```sh
node server.mjs
```

In a second terminal, change to the same demo directory. Paste the path printed
after `Listening on` between the quotes.

```sh
socket='PASTE_THE_SOCKET_PATH_HERE'
invoice_http_request() { curl -q -sS --noproxy '*' --unix-socket "$socket" -w ' %{http_code}\n' "$@"; }
submit_sample_invoice() { invoice_http_request http://localhost/invoices -H 'content-type: application/json' -d "$1"; }
invoice='{"id":"november","cents":[50,75,125]}'
submit_sample_invoice "$invoice"
```

Expect `{"statusUrl":"/invoices/november"} 202`. Only continue after this confirmation.
Read the returned URL while the worker is stopped.

```sh
invoice_http_request http://localhost/invoices/november
```

Expect `{"status":"pending"} 202`. This fresh demo queue has just one invoice.
Run the worker once, then read the same URL again.

```sh
(cd invoice-worker && node first-job/worker.mjs work-next) &&
invoice_http_request http://localhost/invoices/november
```

The worker prints a receipt. The HTTP reply is
`{"status":"succeeded","result":{"count":3,"total":250}} 200`. The total is in cents.

Try a replay, then change one amount under the same ID.

```sh
submit_sample_invoice "$invoice"
submit_sample_invoice '{"id":"november","cents":[50,75,126]}'
invoice_http_request http://localhost/invoices/november
```

The replay returns 202 even though the job finished. The change gets
`{"error":"id_conflict"} 409`. The original total stays 250.

Press Ctrl-C in the first terminal to remove the socket. The saved invoice stays in
`invoice-worker/first-job/requests.sqlite`. A fresh directory gives you an empty queue.

Calling from Python? [Check the status code and the generated model](../python-invoice-client/README.md#handle-both-get-success-codes) for a pending or finished invoice.

Prefer TypeScript? [Generate a client from the OpenAPI contract](../invoice-openapi/README.md#generate-a-typescript-client) and try both GET responses.

## Use it in an existing Node server

Keep `server.mjs` beside `invoice-worker/`. Importing it starts no listener.
The standalone demo treats everyone as `local-demo`, so keep that listener private.
In your own request handler, verify the caller on both POST and GET. Supply your
own `authenticate` and `existingHandler` functions.

```js
import { handleInvoice } from "./server.mjs";

export async function handler(req, res) {
  if (/^\/invoices(?:[/?]|$)/.test(req.url)) {
    const user = await authenticate(req);
    return handleInvoice(req, res, user?.id);
  }
  return existingHandler(req, res);
}
```

Pass a stable, unique account ID as a nonempty string. A missing owner gets 401.
Never trust an ID supplied in the body, URL or an unverified header. Keep personal
data out of invoice IDs because they appear in access logs.

Call the adapter before any body parser. Send JSON with `Content-Type: application/json`.
An upload over 16 KiB gets 413. Set a request timeout and limit requests per user.
A valid request can start one or more short-lived Node processes.

Use a private, persistent disk on the same machine as the API. Review the function
and waiting work first. To process every pending invoice, run one foreground worker
from `invoice-worker/` with `node first-job/worker.mjs serve`.

If you lose a POST reply or get 503, repeat the POST as the same owner with the same ID
and amounts in order. Only poll after a confirmed save. A GET returns 503 with
`{"status":"unknown"}` for missing, inaccessible or unreadable jobs. See the
[route guide](../invoice-job/route.md) for input limits and how to change the report.
