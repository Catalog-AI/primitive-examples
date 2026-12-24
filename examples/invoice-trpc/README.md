# Recover a tRPC mutation after the reply is lost

An invoice request reached the server. The client disconnected before it saw
the reply. Can it retry without creating another job? What if the same HTTP
batch includes a second mutation with different amounts?

Run the [tRPC v11 client](router.test.mts) against the [Fetch adapter](router.mts)
and a separate Node worker. The test uses synthetic invoices and a temporary
SQLite queue. It needs no account, server or API key.

## Try it

From this directory, use Node 24.24+ on 24.x or 26.15.1+ on 26.x with npm 11.
Review the [locked dependencies](package-lock.json) before downloading them.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

Look for two passing tests. The [runner](check.mjs) generates the
[Primitive invoice example](../invoice-job/README.md) in a fresh directory,
type-checks the router and client, runs the tests and removes the directory.
It never picks up work from an existing queue.

- Alice submits `november` with 50, 75 and 125 cents. The test drops the
  successful reply before the client can read it.
- A fresh client retries the same mutation and submits a different amount
  for `november` in the same batch. The HTTP response is **207**. The retry
  resolves with the ID. The changed mutation rejects with `CONFLICT`.
  `Promise.allSettled` keeps both outcomes available to the caller.
- A status query returns `pending`. A separate process saves the total of 250.
  The next pickup is idle. Bob can use the same ID for his own 99-cent invoice.
- The second test loses the `submit` reply for `december`. Alice calls
  `confirm` with the same ID and amounts and gets only `pending`, then
  `succeeded` after the worker runs. Changed amounts reject with `CONFLICT`
  after completion. Bob gets `SERVICE_UNAVAILABLE`, as for a missing invoice.

## Use the pattern in an app

Keep short sums inline. Use a worker for a calculation that can safely run
again and needs to finish after the request ends. This setup needs a Node
server with child processes and private persistent disk shared with the worker.

To keep a local copy, run this once in this directory after installation,
with no existing `invoice-worker/`. Review the generated report and worker
before starting it. The worker serves every pending job in this queue.

```sh
npm exec --offline --ignore-scripts -- primitive-first-worker --init --example
```

```sh
node invoice-worker/first-job/worker.mjs serve --timeout-ms 120000
```

Mount `handle(request, owner)` at `/trpc`. Derive a stable account ID from
your server session and pass `null` if signed out. The test supplies the owner
directly. Use one client per session. Set body and rate limits before tRPC
parses a batch. The client uses POST for queries to keep IDs out of URLs.

Keep the same ID and ordered array of whole-cent strings across retries.
After a lost reply, call `confirm` with both to check the saved request without
writing. It is a tRPC mutation so the amounts travel in a POST body.
If it returns `SERVICE_UNAVAILABLE`, the request may be missing or unreadable.
Check the original queue before retrying. If the request is still approved,
retry `submit` with the same ID and amounts. Only poll `status` after `confirm`
or `submit` resolves. A poll by ID alone could show a previous input. Stop on
`CONFLICT`. Use a new ID only for a new request. Limit retries and back off.

The test uses the real tRPC HTTP encoder and decoder with an in-process
`fetch`. Replace the test transport with your app's authenticated fetch.
[HTTP batching](https://trpc.io/docs/client/links/httpBatchLink) combines
requests for transport. Each mutation can succeed or fail independently.
