# Return HTTP 202 from a Node server and read the saved invoice later

A POST saves the amounts in SQLite. A separate process adds them up. The caller can
leave and come back for the result with a GET. The sum is deliberately small so you
can check it by hand. In a real app, keep a sum this small in the request.

[server.mjs](server.mjs) connects Node’s `IncomingMessage` and `ServerResponse` to
the [generated invoice route](../invoice-job/route.mjs). It uses Node’s built-in
HTTP server and a UNIX socket in a private directory. It opens no TCP port.

Use macOS or Linux, Node 24.24+ on 24.x or 26.15.1+ on 26.x, and curl with
`--unix-socket`. [Try the API without a checkout](#try-it-with-curl) or run the
[HTTP test](test.mjs) from the repository root without installing packages.
It generates a disposable worker and leaves existing queues alone.

```sh
node --test examples/invoice-http/test.mjs
```

Got a 504? [Reproduce a gateway timeout](gateway-timeout.md) before and after the server accepts the invoice. Both replies look the same. [Try it with real NGINX](gateway-timeout.md#try-a-real-nginx-timeout).

## Try it with curl

Choose **one** setup. Use Bash or Zsh. Without a checkout, use npm 11 and allow downloads
from GitHub and npm. This checks the one server file against its SHA-256
and generates the worker in a new private directory. Stop on any error.

```sh
demo=$(mktemp -d "${TMPDIR:-/tmp}/invoice.XXXXXXXX") &&
cd "$demo" &&
curl -q -fsS --max-time 30 -o server.mjs \
  https://raw.githubusercontent.com/primitivesystemsdev/examples/5eb15900db0d14980766a952b66b09d19c23de8a/examples/invoice-http/server.mjs &&
node -e 'const file = require("node:fs").readFileSync("server.mjs")
  if (require("node:crypto").hash("sha256", file) !== "0bcf5029a018a813212352084d629d21eef31db9560f082221bafdef66502749")
    throw Error("Unexpected server.mjs")' &&
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.19.4 --init --example &&
pwd -P
```

Already have this checkout? From the repository root, run this instead.

```sh
demo=$(mktemp -d "${TMPDIR:-/tmp}/invoice.XXXXXXXX") &&
cp examples/invoice-http/server.mjs "$demo/" &&
node_cli="$PWD/examples/first-worker.mjs" &&
cd "$demo" &&
node "$node_cli" --init --example &&
pwd
```

### Start the server

Keep the printed directory path for later. From that directory, review
`server.mjs`, `invoice-worker/report.mts` and `invoice-worker/first-job/job.json`.
Use synthetic data only. The demo treats everyone as one user. The OS can purge
temporary files, so use persistent storage for real work. Keep the socket
path short by creating it under the demo directory.

```sh
TMPDIR=. node server.mjs
```

### Connect with curl

In a second terminal, change to the same directory. Paste the relative path
after `Listening on` between the quotes. Repeat this block in a fresh shell
or whenever the server restarts with a new socket.

```sh
socket='PASTE_THE_SOCKET_PATH_HERE'
invoice_http_request() {
  [ -S "$socket" ] || { echo "Check the demo directory and socket path" >&2; return 1; }
  curl -q -sS --max-time 15 --noproxy '*' --unix-socket "$socket" -w ' %{http_code}\n' "$@"
}
submit_sample_invoice() { invoice_http_request http://localhost/invoices -H 'content-type: application/json' --data-binary "$1"; }
confirm_sample_invoice() { invoice_http_request http://localhost/invoices/requests/confirm -H 'content-type: application/json' --data-binary "$1" -i; }
```

### Save an invoice

```sh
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

### Confirm a lost POST reply

Save a second synthetic request in the demo directory and discard the
submit reply. Run this once. The first command refuses to overwrite the file.

```sh
(set -C && printf '%s' '{"id":"december","cents":[50,75,125]}' > december.json) &&
submit_sample_invoice @december.json >/dev/null
```

Close the client shell. You can also stop the server with Ctrl-C and
[restart it](#start-the-server) in the same directory. Keep the original queue.
In a fresh terminal, [reconnect](#connect-with-curl), then check the saved
request without submitting again.

```sh
confirm_sample_invoice @december.json
```

Expect HTTP 200, `Location: /invoices/december` and
`{"statusUrl":"/invoices/december","status":"pending"}`. Only continue if
both paths match the invoice you sent. The check never runs a job.

```sh
(cd invoice-worker && node first-job/worker.mjs work-next) &&
confirm_sample_invoice @december.json
```

Expect the same path and `"status":"succeeded"`. Read the total, then see what
happens if you try to confirm a different amount under the same ID.

```sh
invoice_http_request http://localhost/invoices/december
confirm_sample_invoice '{"id":"december","cents":[50,75,126]}'
```

The GET returns 250 cents. The check returns `409 id_conflict`. Stop there.
A GET by ID alone could give you a total for the wrong amounts.

A `503 status_unknown` means the save is unconfirmed. Check the original
account and queue. The save might still be in flight. The [confirmation
route](../invoice-job/route.md#check-a-lost-reply) requires a handler generated
by 0.12.0 or later. An older handler can return 404. Installing a new CLI
leaves existing handlers unchanged.

Press Ctrl-C in the first terminal to remove the socket. The saved invoices
stay in `invoice-worker/first-job/requests.sqlite`. When finished, delete only
the temporary demo directory you created, including its synthetic data.

Calling from Python? [Check the status code and the generated model](../python-invoice-client/README.md#handle-both-get-success-codes) for a pending or finished invoice.

Prefer TypeScript? [Generate a client from the OpenAPI contract](../invoice-openapi/README.md#generate-a-typescript-client) and try both GET responses.

## Use it in an existing Node server

Keep `server.mjs` beside `invoice-worker/`. Importing it starts no listener.
The standalone demo treats everyone as `local-demo`, so keep that listener private.
In your own request handler, verify the caller on both POST paths and on GET. Supply your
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

If you lose a POST reply or get `503 save_unknown`, [confirm the original
request](#confirm-a-lost-post-reply) as the same owner with the same ID and
amounts in order. Only poll after a confirmed save. If the check is unavailable,
stop. Repeating a submission on an empty queue can create a new job.
A GET returns 503 with `{"status":"unknown"}` for missing, inaccessible or
unreadable jobs. See the [route guide](../invoice-job/route.md) for input
limits and how to change the report.
