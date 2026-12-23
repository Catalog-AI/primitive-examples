# How do I add a background job to a Node API and return 202?

Save the job, reply with a URL to check, and let a separate worker do the calculation.
This example adds that route to the `invoice-worker/` directory you generated with `--init --example`.
It uses Node 24.24+ on 24.x or 26.15.1+ on 26.x and needs no other packages.

## Check that it works

[route.mjs](route.mjs) needs the generated `requestJobChecked` client and its matching worker.
For an older project, generate the example in a fresh directory and keep existing requests
on their original queue. Run the test from `invoice-worker/`.

```sh
node --test route.test.mjs
```

Look for `pass 2` and `fail 0`. The test drops a reply, finishes that invoice in another process,
then recovers it with the same POST. It uses a temporary copy and leaves your own queue alone.

## Add it to your API

Call the handler after your server has checked who is signed in. This example assumes the file is one level
above `invoice-worker/`. Replace `requireUser` with your own auth.

```js
import { handleInvoiceRequest } from "./invoice-worker/route.mjs";

export async function handler(request) {
  const user = await requireUser(request);
  return handleInvoiceRequest(request, user?.id);
}
```

Send both `/invoices` and `/invoices/:id` to this handler. It takes a Web `Request` and returns a `Response`.
If your server uses Node’s `req` and `res`, convert them first. Use a stable, unique string for each owner.
Never read it from the body, URL or an unverified header.

Start one worker from `invoice-worker/` on macOS or Linux and keep it running beside your API.

```sh
node first-job/worker.mjs serve
```

## What the caller sees

| Request | Reply |
| --- | --- |
| `POST /invoices` with `{"id":"november","cents":[50,75,125]}` | `202` `{"statusUrl":"/invoices/november"}` |
| `GET /invoices/november` before the worker finishes | `202` `{"status":"pending"}` |
| `GET /invoices/november` afterwards | `200` `{"status":"succeeded","result":{"count":3,"total":250}}` |

Send `application/json` up to 16 KiB. Choose an `id` of 1–64 lowercase letters, digits or hyphens,
starting with a letter or digit. Send 1–1,000 amounts from 0 to 100,000,000 cents as plain integers.
Two users can pick the same `id` without seeing each other’s jobs.

## When a reply is not clear

Only poll after a confirmed save. An ID alone could lead to an earlier invoice.

- **Lost the POST reply?** Repeat the POST as the same owner with the same ID and amounts in order.
  A 202 confirms the save even if the worker already finished. GET the returned URL for the current result.
- **POST returns 409 with `id_conflict`.** Stop. This ID already has different amounts, a different
  order or a different job definition. The saved job is unchanged. Use a fresh ID only for a new invoice.
- **POST returns 503 with `save_unknown`.** The save may have succeeded. Retry the same POST as the
  same owner. If it keeps failing, check the worker files and database.
- **GET returns 503 with `unknown`.** The job may be missing, belong to someone else or be unreadable for now.
  The reply is the same each time so it doesn’t reveal another user’s job.
- **GET stays `pending`.** Check that the worker is running. A job that throws also stays pending.

## Before real use

A sum this small belongs inline. Swap in your slower function once the route works, then update the input
checks in `parseJob` and the result check in `poll`. Before editing, finish pending jobs and read the
generated `first-job/README.md`. A new queue needs its own client import and worker. Keep old status
URLs pointing to the original queue.

Keep the API and worker on one machine with a private, persistent disk. The queue stores inputs and results
in a local SQLite file. Each request starts a short Node process and there is no limit per user, so add
rate limits before opening the route to real traffic.
