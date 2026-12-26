# Add a first background job to a Hono API

How much work would queue up if a service handled 70 requests per minute? Submit that one number, return HTTP 202 and collect a capacity report later. The HTTP handler never runs the simulation. [Mount the route in an existing Hono server](#connect-an-existing-server) or try it locally first.

To finish a report on the same machine after your app exits, [queue a saved stock count and download the private result](../examples/stock-report/README.md). That example uses a separate Node process and the local npm CLI.

## Try it locally

Use Node 24.20 or later on the 24.x line. From the examples root, run

```sh
cd hono
npm ci --ignore-scripts
npm run demo
```

Only installation needs internet access. No account, service key, Redis or hosted job is needed. [The demo](demo.ts) calls the mounted Hono routes with [app.request](https://hono.dev/docs/guides/testing). The published TypeScript SDK talks to a temporary HTTP server on loopback. A worker thread runs [the calculation](jobs/capacity.ts). The demo closes the server and removes its temporary SQLite database.

Expect **1,036 overloaded days and a peak backlog of 281 requests**. Every synthetic day starts empty. Each minute brings 0 to 100 requests, then the service handles up to 70. We count a day once if the backlog exceeds two minutes of capacity. The fixed seed gives every candidate the same arrivals across 10,000 days. This checks the worker handoff. Measure real traffic before planning capacity.

## Follow one request

Generate a UUID once in the caller. Persist it before sending the request. The demo covers these outcomes in order.

| Action | Expected behavior |
| --- | --- |
| POST `/capacity/:id` with `{"perMinute":70}` | Save the owner, input, target and idempotency key in one SQLite insert. The fixture returns 429. The SDK makes no automatic retry. |
| Retry explicitly after the wait | The fixture accepts the job and drops the reply. The API returns 503. Keep the UUID. |
| Reopen SQLite and repeat the same POST | HTTP 202 with a run ID and a Location header. A changed input or target gives 409. |
| Repeat a confirmed POST | HTTP 200 with the saved receipt. No further submission. |
| GET the Location | The owner sees queued, then the checked result. Another account gets 404 and a signed-out user gets 401. A mismatched report gives 502. |

A GET can also return 409 while a request is unconfirmed. Repeat the original POST only if starting the work now is still acceptable. A lost reply could also mean the original request never arrived. A fresh UUID can incur another charge. On 429, stop, respect any Retry-After value and check capacity before deciding to try again. The example forwards a positive retry delay supplied in the provider's error body.

## Pick up the report after a refresh

[The OpenAPI 3.1 contract](openapi.json) covers the two application routes. Add your app’s session scheme before generating a client. [The TypeScript reader](receipt.ts) works without a generator or SDK in the browser. Give it the UUID and input you saved before submitting.

```ts
import { waitForCapacity } from "./receipt.ts";

// The caller owns the POST. Resuming an existing request only needs GET.
const outcome = await waitForCapacity({
  endpoint: new URL("/capacity", location.origin).href,
  id: saved.id,
  perMinute: saved.perMinute,
  fetch: window.fetch.bind(window),
});
if (outcome.kind === "succeeded") console.log(outcome.result);
```

For a same-origin cookie session, the browser includes the session on each read. Right after a POST, you can also pass its unread response as `submission` to check the receipt and Location. The reader always uses the original path. It makes at most 20 reads in 60 seconds by default. It never sends a POST.

* On `pending`, keep the UUID and wait at least `retryAfterMs` before resuming. Aborting the read leaves the job alone.
* On `failed`, the job failed, timed out or was cancelled. On `stopped`, inspect the reason. A rate limit stops the reader even if a retry delay was supplied.
* On `unresolved`, check the original request and the service’s deduplication window before deciding whether to submit again.

Run `npm test` to replay the documented responses through Hono and check the reader against a local server and synthetic responses.

## Connect an existing server

Already using the [Node.js starter](https://github.com/honojs/starter/tree/7e2c3ed0a71a5ba47c9914288f1238d14d46570f/templates/nodejs) from `create-hono --template nodejs`? Keep its server and routes. The [template flag](https://github.com/honojs/create-hono/blob/10b308dd8fc8a1838b911bae0df977d4859ad989/src/index.ts#L34-L46) accepts platform names. You can skip scaffolding a second app.

1. Keep your Hono 5 dependency. The [demo](package.json) also uses `@primitivesystemsdev/sdk@0.2.0` and `zod@4.6.7`. Add those dependencies if missing.
2. Choose an unused `src/capacity/` directory. Copy [app.ts](app.ts) to `src/capacity/app.ts` and [jobs/capacity.ts](jobs/capacity.ts) to `src/capacity/jobs/capacity.ts`.
3. In the copied adapter only, change `"./jobs/capacity.ts"` to `"./jobs/capacity.js"`. The starter's `npm run build` emits JavaScript. If you run TypeScript directly like the standalone demo, keep the adapter unchanged and use `.ts` for the local imports below.
4. In `src/app.ts`, add the imports and mount the route on the existing `app` before `export default app`. Replace the session import with your own server-side lookup. Set `CAPACITY_DB` to a private, persistent file outside the checkout. Keep `JOBS_API_KEY` on the server.

```ts
import { DatabaseSync } from "node:sqlite";
import { capacityApi } from "./capacity/app.js";
import { activeUserId } from "./your-session.js";

app.route("/capacity", capacityApi({
  db: new DatabaseSync(process.env.CAPACITY_DB!),
  authenticate: activeUserId, // (request: Request) => Promise<string | null>
  apiKey: process.env.JOBS_API_KEY!,
  baseUrl: "https://primitivesystems.dev",
  target: "my-project/development/capacity-v1",
}));
```

Use the starter’s `npm run build` to check the imports without starting the server or submitting a job. Keep the demo’s simulated identity and loopback provider in tests.

For hosted execution, [install the signed CLI separately](../docs/validate-typescript.md). The lockfile includes the pinned bundler. Keep development and platform-specific optional dependencies installed. From this repository’s `hono/` directory, run `"$CLI" validate jobs/capacity.ts --json` with the absolute CLI path. Review [the manifest](jobs/capacity.json), [pricing](https://primitivesystems.dev/pricing), deployment plan and active job version before submitting work. Use a dedicated project key with only read and run permissions. Set a stable target for one project, environment and calculation revision. Reconcile unfinished requests before switching any of them.

Keep SQLite on durable local storage for a single server. For replicas, use a shared database with equivalent uniqueness and conditional writes. Recheck membership on every request, protect cookie-based POSTs against CSRF, enforce quotas and set retention for saved requests. The input is one integer from 1 to 100. The job receives no user ID, credentials or traffic history.
