# Recover a price audit from a Nuxt server route

A shop wants to check its shopping feed before publishing a sale. The job
service accepts the snapshot but its reply never reaches Nuxt. Can the shop
recover the result after a restart without showing it to another session?

The price audit below uses demo sessions and a simulated job service.
Already have a Nuxt 4 app and need a CSV export?

- **Nuxt and the worker share a persistent disk.** [Add the Nuxt module](https://github.com/primitivesystemsdev/examples/blob/main/examples/first-worker-package/nuxt/README.md)
  from `@primitivesystemsdev/first-worker@0.31.0`. Save a request in SQLite,
  stop Nuxt and run a separate Node worker. Restart Nuxt and read the same
  ID to find the export of 100,000 synthetic rows. Keep the disk private
  and authorize each save and read through your own sign-in.
- **No shared disk.** [Practice recovering a lost receipt offline](#recover-a-csv-receipt-without-a-shared-disk)
  with a separate 200-row sample. After the reply goes missing, the
  handler uses only GET requests to find the result.

## Try the failure locally

Use Node 24.20+ on the 24.x line and npm 11 on macOS or Linux. No account,
service key or hosted job is needed. For a new app, start outside any npm
workspace with `nuxt-feed-audit` unused.

```sh
npm create nuxt@4.2.0 nuxt-feed-audit -- --template gh:primitivesystemsdev/examples/nuxt --packageManager npm --no-gitInit --no-install --no-modules &&
  cd nuxt-feed-audit
```

If you already have the app, skip creation and open its directory (`nuxt/`
in the full repository). Install the locked dependencies and start the demo.

```sh
npm ci --ignore-scripts &&
  npm run dev
```

Open the printed loopback address. Choose **Start price audit** and refresh
the tab after the reply goes missing. Reloading reads the saved request.
Within one minute choose **Recover this audit**, then **Check status** if
needed. Expect **2 prices checked. 1 changed.**

`npm run dev` builds once. The [launcher](demo.mjs) starts Nuxt and a simulated
job service on loopback. A separate Node worker thread runs the [comparison](jobs/lib/price-audit.ts).
The launcher keeps up to 16 synthetic requests in memory. Stopping it ends
the demo. To test a server restart, stop the demo and run these checks.

```sh
npm run build && npm test
```

The [integration test](audit.test.mjs) starts its own loopback service,
restarts the Nuxt child twice and removes its temporary SQLite database on exit.

## Follow the receipt

The test controls when the calculation runs so it can check the queued state.

1. [Create a session](server/api/session.post.ts). The demo issues an opaque
   cookie and stores its hash. Each session gets one fixed synthetic snapshot.
2. [POST /api/audits](server/api/audits/index.post.ts) saves the input, request
   ID and submission key in [SQLite](server/utils/audit.ts) before calling
   the Primitive TypeScript SDK. The fixture drops the first response.
   The app returns 503 with the local ID and `unconfirmed`.
3. After restart, [GET /api/audits/:id](server/api/audits/%5Bid%5D.get.ts)
   reads the saved state without submitting work. A deliberate second POST
   repeats the original key and input. The app saves the job receipt before
   returning 202. The calculation has not run yet.
4. After the next restart the same POST returns the same ID without contacting
   the job service. The original session sees a queued job. Another session
   gets 404 before any provider read. The fixture then runs the shared
   comparison. Two SKUs were compared and one price differs. The test also
   distinguishes missing output from a failed run.

## Deployment boundary

This exercise uses [Nitro’s Node server preset](https://nuxt.com/docs/4.x/getting-started/deployment)
and a single persistent filesystem. The routes require the local fixture.
An ephemeral function, edge runtime or second host cannot rely on this database.
Use your own authentication and a shared transactional store across instances.
Bind each new snapshot to its owner and revision, recheck access on every read,
and keep the provider client on the server.

A repeated POST can start the first job if the original request never arrived.
This synthetic check permits that for one minute and assumes the service retains
the key. If a late start could cause harm, reconcile before another submission.
For a two-row file, [compare locally](https://github.com/primitivesystemsdev/examples/blob/main/docs/price-audit.md). The fixture
returns summary fields from the [price-audit job](https://github.com/primitivesystemsdev/examples/blob/main/jobs/price-audit.ts).
It does not test hosted execution, file publication or download verification.

## Recover a CSV receipt without a shared disk

What if a managed worker accepts an export but Nuxt never gets the run ID?
Try this in the directory containing the price audit. With Node 24.20+ on
24.x and npm 11, run `npm ci --ignore-scripts` once if the locked dependencies
are missing. Then run the [offline test](trial-export.test.mjs).

```sh
node --test trial-export.test.mjs
```

The test uses H3 and the Primitive SDK with simulated HTTP. It adds no app
routes and needs no server, account, project key or credit.

1. The shop approves one export of 200 synthetic rows. The handler claims
   that approval once, checks that the trial is free and saves the trial ID
   and token before submitting. The reply goes missing.
2. A fresh handler checks the owner. Another shop gets a 404 before any
   provider call. This trial belongs to one request, so the handler can
   look up its only run. If there’s no match or more than one run, it stops.
3. The handler saves the recovered run ID and uses GET to check progress.
   It verifies the download and every CSV row. A valid checksum alone
   can’t tell you whether the totals are right.

The handlers share an in-memory record and a simulated identity. In your
app, authenticate the owner on every request. Use a shared transactional
store for the approval, input, submission key and receipt. Keep the trial
token on the server. If the record or access is lost, stop.

**Optional hosted check.** Start a [real trial](https://primitivesystems.dev/try)
only with explicit approval to use shared capacity. This runs a separate
sample. It doesn’t deploy the Nuxt app or run your own export. If a reply
goes missing, [check the original trial](https://github.com/primitivesystemsdev/examples/blob/main/docs/hosted-export.md#keep-the-csv-or-recover-a-lost-reply)
before doing anything else. Don’t open another trial to check the first.
