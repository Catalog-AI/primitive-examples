# Call a Node invoice worker from a generated Python client

Generate a client from the [invoice OpenAPI file](../invoice-openapi/openapi.json).
Submit 1,000 amounts from Python, let the caller exit, then run the Node worker
and read the total from a new Python process. The [local HTTP server](../invoice-http/server.mjs)
uses a private Unix socket. No hosted service, account or API key is needed.

Use macOS or Linux, Bash or Zsh, Python 3.14 with pip, and Node 24.24+ on 24.x
or 26.15.1+ on 26.x. Start in the repository root. The Python install downloads
packages. After setup the demo can run offline.

## Generate and start the demo

Use a fresh directory and stop if any setup command fails.

```sh
demo=$(mktemp -d) &&
cp examples/invoice-http/server.mjs examples/invoice-openapi/openapi.json \
   examples/python-invoice-client/invoice.py "$demo/" &&
node_cli="$PWD/examples/first-worker.mjs" &&
cd "$demo" &&
python3 -m venv .venv &&
. .venv/bin/activate &&
python -m pip install --only-binary=:all: openapi-python-client==0.30.0 &&
openapi-python-client generate --path openapi.json --meta none \
  --output-path invoice_client --fail-on-warning &&
node "$node_cli" --init --example &&
pwd
```

Review the generated `invoice_client/`, `invoice-worker/report.mts` and
`invoice-worker/first-job/job.json`. Keep this single-user demo private.
The server supplies one fixed account. Use only synthetic amounts.

Start the server in that terminal. A short temporary path leaves room for
the socket name on macOS.

```sh
TMPDIR=/tmp node server.mjs
```

## Submit, stop and check

In a second terminal, change to the directory printed by `pwd`. Copy the
socket path after `Listening on` into the assignment below.

```sh
socket='PASTE_THE_SOCKET_PATH_HERE'
.venv/bin/python invoice.py "$socket" submit &&
  .venv/bin/python invoice.py "$socket" check
```

Expect **202** twice. The POST confirms `/invoices/max-batch` in both the
body and the Location header. The GET says `pending`. Only proceed after
confirmation. To practice recovering a lost POST reply, repeat `submit`
unchanged. It should return the same path.

To try a restart, press Ctrl+C in the first terminal after confirmation.
Start the server again from the same directory with `TMPDIR=/tmp node server.mjs`.
Replace `socket` in the second terminal with the new path. The invoice is
still in SQLite. Run the worker once on this fresh queue and check the result.

```sh
(cd invoice-worker && node first-job/worker.mjs work-next) &&
.venv/bin/python invoice.py "$socket" check &&
.venv/bin/python invoice.py "$socket" verify
```

Expect **200** with 1,000 amounts totaling **100,000,000,000 cents**.
`verify` checks the completed result, replays the original POST (202),
changes the first amount under the same ID (409), checks that the original
result is intact (200) and reads an unused ID (503). Stop the server with
Ctrl+C. The SQLite file stays in the private demo directory.

## Handle both GET success codes

[The caller](invoice.py) uses `sync_detailed` so the generated model and
status code are available together. `check` only reads. The
[HTTPX2 transport](https://pydantic.dev/docs/httpx2/advanced/transports/)
sends requests through the socket. The localhost base URL supplies the HTTP
origin. Environment proxies and redirects are off.

- **POST timeout or 503** — Wait, then repeat the same ID and ordered amounts
  for the same account. A GET alone cannot confirm which input was accepted.
- **POST 409** — Stop. The ID already belongs to another input or job version.
- **GET 503** — The route cannot confirm the job. For a confirmed submission,
  wait and retry `check`. A missing job and an inaccessible job look alike.

A 202 confirms the saved input. After a lost reply, skip `check` until the
repeated `submit` confirms that input. A GET by ID alone could return an
earlier invoice.

Before using this pattern with real invoices, authenticate both routes on
the server and bind the account to the verified identity. Keep the server
and worker on the same persistent, private storage.
