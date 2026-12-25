# Read a forecast after the submitting server exits

A run ID alone cannot tell you whether a hosted answer matched the forecast you approved. Keep the original local answer beside the receipt so a new Next.js instance can check it. The hosted route returns only the three forecast counts after the SDK verifies the exact run.

Using Hono on Node.js? [Check the same trial from a read-only Hono route](../hono-forecast/HOSTED.md). The local example below uses Next.js.

Already finished `route-demo-1` in the package skill or local HTTP example?
[Compare that result](README.md#compare-a-forecast-saved-through-http) and skip `demo-1`.

If you’re starting from scratch, [run a stock forecast locally](../first-worker-package/README.md#forecast-stock-for-a-serverless-app).
Keep the completed `demo-1` request. The forecast instructions stage it as
`measure` and compare it with the saved answer.

## Try the route locally before deploying

After `--compare-job` matches, save [forecast-local.ts](forecast-local.ts) and
[export-local.mjs](export-local.mjs) beside the `forecast-worker/` folder.
Review both files. For the unchanged synthetic sample, run this in Bash or Zsh.
Replace `shop-a` with your test account ID. Use just the block for your original request.

**Package skill or local HTTP example**

```sh
answer=$(node forecast-worker/first-job/worker.mjs result-checked route-demo-1 < forecast-worker/sample.json) &&
  printf '%s' "$answer" | FORECAST_DEMO_OWNER=shop-a node export-local.mjs
```

**npm CLI forecast**

```sh
answer=$(node forecast-worker/first-job/worker.mjs result-checked demo-1 < forecast-worker/sample.json) &&
  printf '%s' "$answer" | FORECAST_DEMO_OWNER=shop-a node export-local.mjs
```

This calls the route in memory with a simulated session and 350 units in stock.
Expect `{"status":"local","result":{"trials":10000,"stockouts":623,"totalShortfall":9774}}`.
The sample ran out in 6.23% of simulated months. The command saves a private
`forecast-worker/local.json` and refuses to overwrite it.
Stop on any error.

Copy only `forecast-local.ts` into your app’s server folder. From the directory
containing `forecast-worker/`, load the record for your development server.
Keep it out of source control and client code.

```sh
export FORECAST_LOCAL_RECORD="$(cat forecast-worker/local.json)"
```

In that shell, switch to your app and start it as usual after adding this route.

```ts
// app/api/forecast-demo/route.ts
import { localForecastGET } from "@/server/forecast-local"
import { authorizeDemo } from "@/server/forecast-access"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const GET = localForecastGET(process.env.FORECAST_LOCAL_RECORD, authorizeDemo)
```

Implement `authorizeDemo(request)` in your app. Verify the session and permission
for this stock item on each call. Resolve to `{ owner, stock }` from server
records (a string ID and a unit count), or `null` when denied. Never take
these values from request parameters.
Sign in to the test account and GET `/api/forecast-demo` with stock set to 350.
Restart the app in the same shell and check for the same counts. A change to
351 units returns 409. Another account gets 404. A failed comparison returns
503. None of these errors include a result.

The app reads a trusted local answer without SQLite. The hashes catch mixed
files but cannot prove their origin. This step does no deployment validation,
upload or hosted work. Run `unset FORECAST_LOCAL_RECORD` when done.

## Continue to a hosted trial

[Check the bundle and budget](README.md#check-the-npm-forecast) and keep the
preview folder printed by the command. Stop here for a local comparison.

## Save the trial

If you already submitted this forecast from the CLI or your app, [check that run](README.md#did-the-deployed-calculation-match) and stop here. Preparing a new trial gives it a separate key. Submitting it can incur a second charge.

Before approving an upload, recover the **original local answer** from the directory
containing `forecast-worker/`. Run only the command for the request you compared.

**[Hono](../hono-forecast/SERVERLESS.md#reuse-the-finished-request)** (from `examples/hono-forecast/`)

```sh
node forecast-worker/first-job/worker.mjs result-checked bf7385b4635e49938898853697a583d2 < forecast-worker/sample.json
```

**[Package skill or local HTTP example](README.md#compare-a-forecast-saved-through-http)**

```sh
node forecast-worker/first-job/worker.mjs result-checked route-demo-1 < forecast-worker/sample.json
```

**[npm CLI forecast](../first-worker-package/README.md#forecast-stock-for-a-serverless-app)**

```sh
node forecast-worker/first-job/worker.mjs result-checked demo-1 < forecast-worker/sample.json
```

For the unchanged sample, expect `{"trials":10000,"stockouts":623,"totalShortfall":9774}`.
Keep the full JSON as `savedResult` in its original key order. The percentage alone won’t work.
On any error or mismatch, stop and check the original disk, ID and input. Don’t create another request.

Follow steps 1 and 2 of [Connect the app](README.md#connect-the-app) to verify the
target and cost. Use a separately approved, unchanged development deployment.
Use Node 24.24+ on 24.x and install `@primitivesystemsdev/sdk@0.2.3`
in the server app. Its `runs.snapshot` method checks one run against fresh evidence.

1. Copy [forecast-route.ts](forecast-route.ts), [hosted.mjs](hosted.mjs) and [hosted.d.mts](hosted.d.mts) into a server-only folder. Keep [check-job-input.mjs](../check-job-input.mjs) one directory above it.
2. Apply [forecast.sql](forecast.sql) once to a private PostgreSQL database shared by the app instances. For example, pass `(sql, values) => pool.query(sql, values)` with a PostgreSQL pool. Use one committed statement per call, exact text comparisons and no parameter logging. Do not wrap submission in a larger transaction. The claim must survive a process exit before the network reply. Local serverless disk will not do that.
3. In a trusted server task, authorize the owner and persist one stable app request ID. Use the same identifiers and reviewed target on every instance. Keep four private inputs. Read `forecast-worker/sample.json` as a Buffer for `originalBytes`. For `savedResult`, `comparison` and `preview`, parse the checked answer above, `comparison.json` from your stage (usually `forecast-worker/review/`) and `preview.json` from the offline bundle check.

```ts
import { forecastTrial } from "@/server/bring-a-job/forecast-route"

const trial = forecastTrial(query, ownerId, requestId, target)
const review = await trial.prepare({ originalBytes, savedResult, comparison, preview })
```

Use the [target fields and approval checks](README.md#did-the-deployed-calculation-match). An app request ID can contain 1–64 letters, digits, underscores or hyphens and must begin with a letter or digit. The database stores the answer and receipt as text so the JSON key order survives. Protect both columns. Never put a key or secret in the answer. Preparation is local to your app and database.

Only after a separate spending approval for `review.reviewSha256`, recreate the trial and call `await trial.submit(runKey, approvedSha256, originalBytes)` with server-side read and run access. This can incur a charge. Keep the original owner, app request ID, target, approval, database row and four private inputs.

After a lost reply or restart, use that same app request ID with the [read-only route](#mount-a-read-only-route). Preparing a new ID won’t recover the first run.

## Mount a read-only route

```ts
// app/api/forecasts/[id]/route.ts
import { forecastGET } from "@/server/bring-a-job/forecast-route"
import { query, authorizeForecast } from "@/server/forecast-access"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const GET = forecastGET(query, authorizeForecast)
```

Supply the two app functions. Use a read-only database connection here. On each call, `authorizeForecast(request, id)` must check the current session and permission for this forecast. Return `null` if denied or `{ owner, target, readKey }` from trusted server records. Use only read scope. Resolve the original target from the saved request, even if another version is active. The route checks access again after the SDK call. The owner, project, target and key never come from URL parameters or a request body.

| GET response | Next action |
| --- | --- |
| 200 `matched` | Read `result.trials`, `result.stockouts` and `result.totalShortfall`. |
| 202 `pending` | Check this same URL later. |
| 404 `missing` | Check access, project and request ID. |
| 409 `prepared`, `failed` or `different` | Stop. No verified match is available. |
| 503 `unverified` | Check the stored answer, project, version and evidence. Retry only the read. |
| 409 `unknown` | A submission might still be completing. Check the same URL later. If unresolved, ask the operator to reconcile the original request. |

For an unresolved receipt, preserve the original row and approval. Keep the idempotency key private. A recorded `reconcileId` is a lead for a scoped operator read, never proof of an approved result. Do not pick a run from history, edit the claim or submit again to recover a reply.

## Add a status control

Copy [forecast-control.mjs](forecast-control.mjs) beside this client component. The snippets use TypeScript with `allowJs` enabled and `checkJs` off.

```tsx
// components/saved-forecast.tsx
"use client"
import { useEffect, useRef } from "react"
import { mountForecastControl } from "./forecast-control.mjs"

export function SavedForecast({ id, accountId }: { id: string; accountId: string }) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => mountForecastControl(root.current, { id }), [id, accountId])
  // The key removes the old answer as soon as the ID or account changes.
  return <div key={`${accountId}:${id}`} ref={root} />
}
```

```tsx
// app/dashboard/forecast/page.tsx
import { SavedForecast } from "@/components/saved-forecast"
import { loadApprovedForecast } from "@/server/forecast-access"

export const dynamic = "force-dynamic"

export default async function Page() {
  const approved = await loadApprovedForecast()
  if (!approved) return <p>No saved forecast is available for this account.</p>
  return (
    <>
      <noscript>Enable JavaScript to check your saved forecast.</noscript>
      <SavedForecast id={approved.requestId} accountId={approved.accountId} />
    </>
  )
}
```

In `loadApprovedForecast()`, check the current session and access to the saved request. Return `null` for both missing and denied requests. Otherwise return the original `requestId` and a non-secret `accountId`. Change `accountId` when the signed-in user, workspace or project changes.

Loading the page does not check the forecast. Each click sends at most one GET to `/api/forecasts/<id>` and waits up to 15 seconds. The control does not poll, retry or submit. It shows numbers only for a valid 200 `matched` reply.

Keep these checks on the server.

- Check the session and forecast permission on every GET with `authorizeForecast`. Hiding the control does not protect the route.
- Keep the dashboard private and uncached. Send only the request ID and `accountId` to this component, never the target, receipt or read key.
- Verify the exact run in `forecastGET`. The browser checks only the reply's format and limits.
- Limit how often a user can call the route. A new click can cause another SDK read.
- Answer this path without redirects. A login, `basePath` or `trailingSlash` redirect appears as an unreadable status. If you use either setting, change the URL in the helper to match.

The reply omits the request ID and account. If another tab changes the session, use your app’s sign-in events to clear this page and reload it. A key change in this component only takes effect when React renders it again.

Run `node --test examples/bring-a-job/forecast-control.test.mjs` from the repository root to check the control with simulated clicks and replies. This test needs no account.
