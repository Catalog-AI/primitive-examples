# How do I add a background job to a Node API and return 202?

Save the job, reply with a URL to check, and let a separate worker do the calculation.
This example adds that route to the `invoice-worker/` directory you generated with `--init --example`.
It uses Node 24.24+ on 24.x or 26.15.1+ on 26.x and needs no other packages.

## Check that it works

The 0.12.0 example includes [route.mjs](route.mjs) and its matching client and worker.
For an older project, [generate a fresh directory](#older-generated-projects) and keep existing
requests on their original queue. Run the test from `invoice-worker/`.

```sh
node --test route.test.mjs
```

Look for `pass 2` and `fail 0`. The test drops a reply, finishes that invoice in another process,
then recovers it with a read-only check and with the same POST. It uses made-up amounts in a temporary
copy and leaves your own queue alone.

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

In TypeScript, use `handler(request: Request): Promise<Response>`. Keep `.mjs` in the import.
[route.d.mts](route.d.mts) beside `route.mjs` describes the call. Pass a stable string ID
from your server session. An `undefined` owner returns HTTP 401.

`tsc` leaves the worker in place. If `src/handler.ts` builds to `dist/handler.js`,
keep `invoice-worker/` at the project root and import `../invoice-worker/route.mjs`.
That path works from both directories and keeps the queue out of the build output.

Send these three routes to the handler, all behind the same auth.

- `POST /invoices`
- `POST /invoices/requests/confirm`
- `GET /invoices/:id`

A router pattern like `/invoices/:id` usually matches one segment, so add the confirm path explicitly.
Pass the full path and leave the body unread. The handler takes a Web `Request` and returns a `Response`.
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
| `POST /invoices/requests/confirm` with the original body | `200` `{"statusUrl":"/invoices/november","status":"pending"}` or `"succeeded"` |

Send `application/json` up to 16 KiB. Choose an `id` of 1–64 lowercase letters, digits or hyphens,
starting with a letter or digit. Send 1–1,000 amounts from 0 to 100,000,000 cents as plain integers.
Send each field once. If a body contains two `cents` lists or two `id` fields, both POSTs return
400. Check the original invoice before sending a corrected body. A 400 from confirmation
doesn’t tell you whether an earlier request was saved.
Two users can pick the same `id` without seeing each other’s jobs.

## When a reply is not clear

Only poll after a confirmed save. An ID alone could lead to an earlier invoice.

- **Lost the POST reply?** [Check the original invoice](#check-a-lost-reply). If the job is still
  approved and you have the original queue, you can also repeat the POST as the same owner
  with the same ID and amounts in order. A 202 confirms the save even after pickup.
  GET the returned URL for the current result.
- **POST returns 409 with `id_conflict`.** Stop. This ID already has different amounts, a different
  order or a different job definition. The saved job is unchanged. Use a fresh ID only for a new invoice.
- **POST returns 503 with `save_unknown`.** The save may have succeeded.
  [Check the original invoice](#check-a-lost-reply) before deciding whether to retry.
- **GET returns 503 with `unknown`.** The job may be missing, belong to someone else or be unreadable for now.
  The reply is the same each time so it doesn’t reveal another user’s job.
- **GET stays `pending`.** Check that the worker is running. A job that throws also stays pending.

### Check a lost reply

POST the original body to `/invoices/requests/confirm` as the same owner. JSON spacing can differ, but
the ID and the amounts in order must match. The check saves no work, runs no calculation and returns no total.

```js
// In your client. Add the same credentials you use for POST /invoices.
const reply = await fetch("/invoices/requests/confirm", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ id: "november", cents: [50, 75, 125] }),
});
```

- **200** confirms the save. GET `statusUrl` for the result, now or once the worker finishes.
- **409 `id_conflict`** means this ID has different amounts, a different order or a different job
  definition. Stop and don’t read its result as this invoice.
- **503 `status_unknown`** proves nothing. The job may be missing, still being saved or unreadable for now.
  Another owner’s job gets the same reply. Check again, or repeat the original POST only if the job
  is still approved. If the queue’s disk was lost or replaced, restore it first. Posting to an empty
  replacement can create a second job.

Any other reply, such as a 404 or 429, also leaves the save unconfirmed.

### Older generated projects

Updating the CLI leaves generated files unchanged. If your `route.mjs` doesn’t contain
`/requests/confirm`, that path returns 404 even for a saved job. Check the original queue and approval before retrying the same POST.

Don’t copy this `route.mjs` beside a client older than 0.11.0. The import of `readJobStatusChecked`
fails and takes every invoice route down with it. Generate a fresh directory for new invoices and keep
old requests and status URLs on their original route, worker and queue.

## Before real use

A sum this small belongs inline. Swap in your slower function once the route works, then update the input
checks in `parseJob` and the result check in `poll`. Before editing, finish pending jobs and read the
generated `first-job/README.md`. A new queue needs its own client import and worker. Keep old status
URLs pointing to the original queue.

Keep the API and worker on one machine with a private, persistent disk. The queue stores inputs and results
in a local SQLite file. Each request starts a short Node process and there is no limit per user, so add
rate limits before opening the route to real traffic. Include the confirm path, since a check costs a
process too, and have clients wait longer between repeated checks.

Try the route and its recovery steps with made-up amounts only. Keep real invoices and personal data out
of tests, IDs and logs.
