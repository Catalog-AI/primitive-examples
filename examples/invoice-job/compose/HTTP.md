# Keep an HTTP request after the caller exits

Already sent the invoice? [Check the original request](#did-the-post-save) using the same project, volume and `http.mjs`.

For a new project, complete [the one-time setup](README.md#set-up-a-new-job-once) and copy [http.mjs](http.mjs) beside `compose.yaml`. Keep using `invoice_compose` from that guide. Stop the worker if it's running.

Each caller talks to the generated [invoice handler](../route.mjs) over a private Unix socket, then exits. No TCP port is open. Use the 0.12.0 image for this walkthrough. Older images lack the confirmation route. Copying a new caller into an old project cannot add that route.

## Save a job in one container and check it in another

```sh
invoice_compose run --rm -T --entrypoint node caller --input-type=module - post < http.mjs
```

Expect HTTP 202 and `Location: /invoices/http-invoice`. The process that answered the POST is gone.

### Did the POST save?

If you missed the reply, run this check without posting another job.

```sh
invoice_compose run --rm -T --entrypoint node caller --input-type=module - confirm < http.mjs
```

This sends the same ID and ordered amounts to `POST /invoices/requests/confirm` under the same owner. A matching job returns HTTP 200 with `pending` or `succeeded`. It creates no job and returns no total.

If confirmation fails, the caller exits without fetching the result. Stop on 409 (different input or job definition) or 503 (unknown, including a missing job or wrong account). Check the original account and volume. A 404 may mean the handler is too old. Never infer a match from the ID alone.

Read the invoice in another container. Every `get` checks the input again and requires the expected path in both `Location` and `statusUrl` before sending GET.

```sh
invoice_compose run --rm -T --entrypoint node caller --input-type=module - get < http.mjs
```

On the first run, expect HTTP 202 and `pending`. Start the worker.

```sh
invoice_compose up --detach worker &&
invoice_compose logs worker
```

## Read the result after the worker stops

When the log reports completion, stop the service. Repeat the GET.

```sh
invoice_compose stop worker &&
invoice_compose run --rm -T --entrypoint node caller --input-type=module - get < http.mjs
```

Expect HTTP 200 with `{"status":"succeeded","result":{"count":3,"total":8848}}`. Include this one job if you check totals in the main walkthrough.

## In your app

Authenticate all three routes. Give the handler an owner ID from a verified server session. This local test fixes the owner and body in code. It does not test authentication or a public server.

Only the queue and the socket's temporary directory need writable storage. A forced kill can leave a private `http-*` directory in the volume. The caller normally removes it on exit. Follow the [shutdown steps](README.md#stop-and-come-back-later) when you're done.
