# Finish a stock report after a Hono app exits

When a shop closes a stock count, estimate how often that quantity would run out in 30 days. [The worker](forecast.mts) simulates 100,000 months with a fixed seed and daily demand from 0 to 20 units. Only the quantity goes into the calculation. Hono checks access before saving a request and again before downloading the result.

## Try two stock counts

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x, with npm 11. In an existing Hono app, put [forecast.mts](forecast.mts), [reports.mts](reports.mts) and [visit.mts](visit.mts) in a new private `stock-report/` directory. Only the walkthrough needs `visit.mts`.

For a standalone demo from the examples checkout, install just Hono here.

```sh
cd examples/stock-report
npm install --prefix . --ignore-scripts --no-save --package-lock=false hono@5.0.5
```

If you already have a `first-job-stock/` from an earlier release, follow [the upgrade steps](#upgrade-an-existing-setup) instead of running the generator there.

From inside the new `stock-report/`, create the queue once. The generator downloads from npm and creates `first-job-stock/` without running your code. Review the function and `first-job-stock/job.json` before running the worker. It runs with your local permissions.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.8.1 --init --from './forecast.mts#forecast' --name stock &&
node visit.mts request
```

The caller uses test sessions and `app.request()`. It prints `202 /stock/41` and exits. Open another terminal in the same directory. No server, account or network is needed after setup.

```sh
node first-job-stock/worker.mjs work-next
node visit.mts download
```

Expect `{"stock":300,"stockouts":49173}`. Both visits check that another shop gets 404. Try a second count with the same quantity. It has a different job ID and the same result.

```sh
node visit.mts request 42
node first-job-stock/worker.mjs work-next
node visit.mts download 42
```

## Try a changed count

[conflict.mts](conflict.mts) saves 300 units for a revision, then tries 301 before and after the worker runs. It needs an unused queue and stops if `requests.sqlite` already exists. From `stock-report/`, set up a separate directory. Skip the `npm install` line if your app already provides Hono.

```sh
mkdir -m 700 ../stock-conflict &&
  cp conflict.mts forecast.mts reports.mts ../stock-conflict/ &&
  cd ../stock-conflict &&
  npm install --prefix . --ignore-scripts --no-save --package-lock=false hono@5.0.5 &&
  npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.8.1 --init --from './forecast.mts#forecast' --name stock &&
  node conflict.mts
```

Expect

```text
before: same count 202, changed count 409, other shop 404
after: same count 303, changed count 409, other shop 404, report still 300
```

The script runs only its own job, using `work-next --id`. To repeat it, use another new directory name. Return to `stock-report/` for the other walkthroughs.

## Mount the handler

In your Hono app, register the handler with your session and inventory lookup. Keep the test sessions out of your app.

```ts
import { stockReport } from "./stock-report/reports.mts";

app.on(["POST", "GET"], "/stock/:revision", stockReport({
  authenticate: activeShopId,
  readCount: closedCountForShop,
}));
```

Return a stable shop ID or `null` from `activeShopId(request)`. On each request, `closedCountForShop(shopId, revision)` must check access and return the immutable count (0–999) or `null`. Use positive decimal revisions up to nine digits, unique within the shop. Protect cookie-based POSTs against CSRF.

POST the revision URL without a body. Retry a lost reply with the same URL and shop. GET the Location for pending (202) or the private JSON attachment (200). Repeating a completed POST redirects there (303). GET never starts work.

- **POST 409** with `{"error":"revision_conflict"}` means this revision was already saved with a different count or job definition. The saved job is unchanged. Stop retrying. Record a corrected count under a new revision. If the count didn't change, check `job.json`.
- **POST 503** with `{"error":"save_unconfirmed"}` leaves the outcome unknown. Repeat the same POST as the same shop with the count unchanged. Wait for a 202 or 303 before reading the report.
- **GET 503** means the report could not be read or doesn't match the current count. A missing job and a failed status read look alike.

A pending GET (202) cannot tell you which count was saved. Only POST reports a conflict.

For a tab that stays open, [show when the report is ready](EVENTS.md) without another POST.

Keep `first-job-stock/` on private, persistent storage on one host. Requests wait until a worker runs. Use one [foreground worker](../first-job.md#keep-a-worker-running) for automatic pickup. Calculations can repeat after interruption. Keep the code and counts stable while jobs are pending.

This handler calls the generated client directly. For routes that accept JSON from the caller, the [shadcn adapter](../own-function/INSTALL.md#connect-your-app) includes its own sample client alongside your generated queue.

## Upgrade an existing setup

The updated `reports.mts` uses `requestJobChecked`, available since 0.8.0. Leave an older `first-job-stock/`, its queue and its `reports.mts` in place. Set up this version in a new directory and send only new revisions to it. Keep the old handler and worker for revisions already saved there. The queues are separate, so the new one cannot detect conflicts with old requests, and posting an old revision to it starts new work.
