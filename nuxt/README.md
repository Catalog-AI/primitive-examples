# Recover a price audit from a Nuxt server route

A shop wants to check its shopping feed before publishing a sale. The job
service accepts the snapshot but its reply never reaches Nuxt. Can the shop
recover the result after a restart without showing it to another session?

## Try the failure locally

Keep this directory beside [the shared price comparison](../jobs/lib/price-audit.ts)
in the examples checkout. Use Node 24.20+ on the 24.x line and npm 11 on
macOS or Linux. From `nuxt/` run

```sh
npm ci --ignore-scripts
npm run build
npm test
```

Installation downloads dependencies. The [integration test](audit.test.mjs)
starts the built Nuxt server and an HTTP fixture on loopback. It stops and
restarts its own Nuxt child twice. The test removes its temporary SQLite
database on exit. No account, service key or hosted job is needed.

## Follow the receipt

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
and a single persistent filesystem. The routes require the test fixture.
An ephemeral function, edge runtime or second host cannot rely on this database.
Use your own authentication and a shared transactional store across instances.
Bind each new snapshot to its owner and revision, recheck access on every read,
and keep the provider client on the server.

A repeated POST can start the first job if the original request never arrived.
This synthetic check permits that for one minute and assumes the service retains
the key. If a late start could cause harm, reconcile before another submission.
For a two-row file, [compare locally](../docs/price-audit.md). The fixture
returns summary fields from the [price-audit job](../jobs/price-audit.ts).
It does not test hosted execution, file publication or download verification.
