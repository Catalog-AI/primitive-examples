# Keep an HTTP request after the caller exits

Complete [the one-time setup](README.md#set-up-a-new-job-once) and copy [http.mjs](http.mjs) beside `compose.yaml`. Keep using `invoice_compose` from that guide. Stop the worker if it's running.

Each command below starts a disposable caller. It sends one HTTP request over a private Unix socket to the generated [invoice handler](../route.mjs), checks the response, then exits. No TCP port is open.

## Save a job in one container and check it in another

```sh
invoice_compose run --rm -T --entrypoint node caller --input-type=module - post < http.mjs
```

Expect HTTP 202 and `Location: /invoices/http-invoice`. The process that answered the POST is gone. Read the same URL in a new container.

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

Expect HTTP 200 with `{"status":"succeeded","result":{"count":3,"total":8848}}`. Try the same POST again. It still returns 202 with the original URL. The GET still returns 8,848 cents. This added one job to the queue. Include it if you check totals in the main walkthrough.

After a lost POST reply, retry with the original ID and body. A GET alone can't tell which amounts the handler received. A missing or unreadable job returns 503 and fails the exercise.

## In your app

Authenticate both requests. Give the handler an owner ID from a verified server session. This local test fixes the owner and body in code. It does not test authentication or a public server.

Only the queue and the socket's temporary directory need writable storage. A forced kill can leave a private `http-*` directory in the volume. The caller normally removes it on exit. Follow the [shutdown steps](README.md#stop-and-come-back-later) when you're done.
