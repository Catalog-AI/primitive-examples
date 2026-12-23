# Recover a lost job receipt in a Vercel Workflow

A customer asks for an [inventory simulation](../jobs/inventory.ts). Your server
returns a request ID while the calculation runs. What if the worker service
accepted the job but the connection broke before it returned the receipt?

Use an ordinary Workflow step if it can do the calculation itself. This example
is for an app that already uses Workflow for orchestration and wants a separate
worker for bounded TypeScript computation. Primitive Systems is the worker
provider in this example. The inventory job needs only a small JSON input and
no network access.

## Try the lost reply locally

From this directory with Node 24.20 or later on 24.x, run

```sh
npm ci --ignore-scripts
npm run check
npm test -- --reporter=verbose
```

Installation fetches pinned packages. Tests run the real Workflow SDK locally
and the published Primitive SDK against a temporary HTTP server on 127.0.0.1.
All job replies are synthetic. No account, deployment, API key or paid job is
needed. The tests use a temporary SQLite database and skip timer delays by
waking specific sleeps.

## Follow one request

1. [The handler](handler.ts) reserves the authenticated owner’s request ID
   and stock count before calling `start()`. It returns HTTP 202 with the
   request ID once enqueued. The browser can repeat the same request or check
   status after a lost reply. Changing the stock count returns 409. Another
   owner cannot read the result.
2. [The first step](inventory.ts) saves the workflow ID and sends the
   simulation with a random ticket from the reservation as the idempotency
   key. The fixture records the POST and drops its reply. Workflow retries
   once with identical input and key. The test observes two POSTs, one
   distinct accepted key and one saved job ID. The SDK’s own retries are off.
3. A separate read step sees a running job. The workflow calls
   [sleep](https://workflow-sdk.dev/docs/api-reference/workflow/sleep)
   between reads. No HTTP handler or step waits for the timer. The
   [integration test](inventory.integration.test.ts) wakes the workflow
   and checks the report. A transient read failure retries only that read.
4. `state` describes the workflow. Inspect `result.outcome` separately.
   A completed workflow can report a failed job, missing output or
   `still_pending` after three polls. Keep the receipt and read the same
   job later. This sample stops there and never cancels the job.

## Before adapting this to a server

- Derive the owner from your session and check current permissions before
  returning data. Retain one request ID per deliberate customer action.
  Replace [single-machine SQLite](store.ts) with a shared transactional store.
  If `start()` throws, the handler returns HTTP 503 with `start_unconfirmed`.
  A crash before enqueueing can leave the same state. Repeating the request
  with its original ID will check the reservation. Reconcile the record before
  starting anything else.
  The first step can repair a lost workflow ID only if the workflow ran.
- The client deliberately targets only the local fixture. A hosted integration
  needs a deployed job, a server-side client inside the steps, a fixed target
  and explicit budget approval. Keep credentials out of durable arguments
  and results. Check [worker limits](https://primitivesystems.dev/limits).
- A [retry after a lost reply](../docs/field-guide.md#what-happens-when-the-server-loses-the-response)
  can start the first job if the request never arrived. The sample allows
  that for one minute from reservation and assumes the same job, environment,
  input and retained key. If a late start could cause harm, disable automatic
  submission retries and reconcile instead. The fixture tests the client’s
  behavior, without proving hosted deduplication or measuring compute time.
