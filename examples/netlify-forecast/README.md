# Check a forecast after the Netlify Function exits

Keep a quick calculation in the request. Netlify gives a [synchronous function 60 seconds](https://docs.netlify.com/build/functions/configuration/). For work that fits in 15 minutes, use a [Background Function](https://docs.netlify.com/build/functions/background-functions/) and save its result. If you can split the work into retryable steps, consider [Async Workloads](https://docs.netlify.com/build/async-workloads/overview/).

Use this pattern when a measured calculation needs one longer attempt. The [TypeScript job](jobs/stock-year.ts) simulates demand for a warehouse that receives ten units each morning. Daily demand ranges from zero to 20 units. How many simulated years run short at least once? Its [manifest](jobs/stock-year.json) allows one 30-minute attempt. The small test runs quickly. Measure your input before choosing a timeout.

## Lose the reply locally

From the examples repository with Node 24.24+ on 24.x, review the files and install just the SDK in a disposable copy. Only the install needs network access.

```sh
trial=$(mktemp -d "${TMPDIR:-/tmp}/netlify-forecast.XXXXXXXX") &&
cp -R examples/netlify-forecast/. "$trial/" &&
cd "$trial" &&
printf '%s\n' '{"private":true,"type":"module"}' > package.json &&
npm install --ignore-scripts --no-audit --no-fund --save-exact @primitivesystemsdev/sdk@0.2.3 &&
node --test forecast.test.mjs
```

The [test](forecast.test.mjs) starts a new Node process for each request. It uses the real SDK, synthetic HTTP and an in-memory stand-in for Netlify Blobs. The simulated service accepts the first request and loses the reply. GET reports `unknown`. One separately authorized retry recovers the same receipt. A later GET returns **379 years with a stockout out of 1,000** for seed 41 and reserve 100. The test sends no requests to Netlify or Primitive and spends no credit.

## Measure your calculation first

In the same directory, time a larger synthetic batch. This runs only the calculation, without the app or the queue.

```sh
node --input-type=module <<'JS'
import job from "./jobs/stock-year.ts";
const input = job.input.parse({ seed: 41, reserve: 100, years: 100000 });
const signal = AbortSignal.timeout(60000);
const start = performance.now();
const result = await job.run(input, { signal });
console.log({ ...result, elapsedMs: Math.ceil(performance.now() - start) });
JS
```

You should get 37,144 years with a stockout. On one arm64 Mac, 100,000 years took about a second. For that case we’d start with a synchronous function. Measure on the target host and include the other work in your request. Only consider moving the calculation if the measurements justify it.

At 100 million years, the same calculation took 14 minutes 53 seconds on one Mac. Changing the arithmetic brought that down to 3 minutes 29 seconds. Both versions counted 37,055,202 years with a stockout. [Try a smaller batch on a local worker](local/README.md) and check how long it takes on your machine.

## Connect an existing Netlify app

1. Use only non-sensitive JSON and a calculation that needs no network, native packages or app secrets. In the copy, use the [verified CLI](https://primitivesystems.dev/docs/install) and esbuild 0.28.2 to run `primitivectl validate jobs/stock-year.ts --json` and `primitivectl deploy --dry-run jobs/stock-year.ts --json`. Review all inputs, the digest and the maximum credit hold. Get separate approval to deploy and activate the job, then to spend credit on one run. Keep version changes paused during submission. The active version can change between preflight and acceptance. If it does, the app withholds the result but the run can still cost credit.
2. In the app, use Node 24 with the same SDK and [`@netlify/blobs` 11.1.15](https://docs.netlify.com/build/data-and-storage/netlify-blobs/). Copy [forecast.mjs](forecast.mjs) and its `jobs/` directory to `lib/stock/`. Configure two server-only [Functions secrets](https://docs.netlify.com/build/functions/environment-variables/) for the same project and environment. Give `FORECAST_READ_KEY` only `read`, and `FORECAST_RUN_KEY` only `read` and `run`. Keep credentials out of browser code, records and logs. A site-wide store survives redeploys and is accessible to other deploy contexts. Use a separate trusted site if previews can run untrusted code.
3. Supply your own `authorize` below. Put this request handler in `netlify/functions/stock.mjs`.

```js
import { getStore } from "@netlify/blobs";
import { forecast } from "../../lib/stock/forecast.mjs";
import { authorize } from "../../lib/forecast-approval.mjs";

export const config = { path: "/api/forecasts/:id" };
export default (request, context) => forecast(request, context, {
  store: getStore("stock-year-receipts"),
  authorize,
  apiKey: request.method === "GET" ? process.env.FORECAST_READ_KEY : process.env.FORECAST_RUN_KEY,
});
```

`authorize(request, id, action)` checks the session, current ownership and permission for `read`, `start` or `retry`. Check CSRF on POST. Return null on denial. This read-only lookup may run twice. Load the following immutable fields from the app's approval record, never from the browser.

- A unique, opaque `id` (1–80 letters, digits, `_` or `-`), an opaque `owner` and exact `input` such as `{ "seed": 41, "reserve": 100, "years": 1000 }`.
- The approved `workspaceId`, `projectId`, `environment`, `versionId`, bundle `digest` and `maxCreditMicroUsd`.
- A launch deadline `startBefore` in epoch milliseconds. Leave `retryBefore` null unless you can confirm the service's key retention for that project. If confirmed, set `retryBefore` in epoch milliseconds inside the guaranteed window before the first send. Never extend it or use result expiry as a substitute.

## Recover a lost response

Send a bodyless POST with `X-Forecast-Action: start` to `/api/forecasts/<id>`. A 202 means the function saved a receipt. GET that same URL after a reload or timeout. It can return `pending` or `ready` and never creates a run. Verification checks the receipt, scope, version, execution evidence and echoed inputs. It cannot establish the mathematical accuracy of a new model.

Keep the claim and receipt for the lifetime of the request ID. Use a different ID for a new approval, even if the calculation takes the same input. The [conditional writes](forecast.mjs) prevent two concurrent launches from both claiming the same ID.

| Response | Next step |
| --- | --- |
| `202 accepted` or `200 pending` | Check the same URL with GET later. |
| `409 check_status` | Another write may have won. Read the record with GET. |
| `409 changed`, `blocked`, `stopped` or `unverified` | Stop and review the original approval, receipt and job version. |
| `200 ready` | Use the verified result for this owner and request. |

An `unknown` response with no saved receipt leaves acceptance unresolved. Preserve the record. Only after explicit approval for a possible first charge, while **both** deadlines are open, allow one bodyless POST with `X-Forecast-Action: retry`. It reuses the original input and key. If the first request never reached the service, work can start now. If permission, retention or scope is uncertain, stop and [reconcile from a trusted receipt](https://github.com/primitivesystemsdev/typescript-sdk#what-can-i-do-after-a-lost-response). Never delete the claim, mint another ID or retry from a polling loop.
