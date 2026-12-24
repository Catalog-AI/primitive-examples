# Read a forecast after the submitting server exits

A run ID alone cannot tell you whether a hosted answer matched the forecast you approved. Keep the original local answer beside the receipt so a new Next.js instance can check it. This example returns only the three forecast counts after the SDK verifies the exact run.

[Run a stock forecast locally](../first-worker-package/README.md#forecast-stock-for-a-serverless-app).
Keep the completed `demo-1` request. [Stage it as `measure`](../first-worker-package/README.md#take-a-finished-calculation-to-a-serverless-app)
and [check the bundle](README.md#check-the-bundle). Stop here for a local comparison.

To continue, use a separately approved, unchanged deployment in a development
project. Use Node 24.24+ on 24.x and install `@primitivesystemsdev/sdk@0.2.3`
in the server app. Its `runs.snapshot` method checks one run against fresh evidence.

## Save the trial

1. Copy [forecast-route.ts](forecast-route.ts), [hosted.mjs](hosted.mjs) and [hosted.d.mts](hosted.d.mts) into a server-only folder. Keep [check-job-input.mjs](../check-job-input.mjs) one directory above it.
2. Apply [forecast.sql](forecast.sql) once to a private PostgreSQL database shared by the app instances. For example, pass `(sql, values) => pool.query(sql, values)` with a PostgreSQL pool. Use one committed statement per call, exact text comparisons and no parameter logging. Do not wrap submission in a larger transaction. The claim must survive a process exit before the network reply. Local serverless disk will not do that.
3. In a trusted server task, authorize the owner and persist one stable app request ID. Use the same identifiers and reviewed target on every instance. Keep four private inputs. Read `sample.json` as a Buffer for `originalBytes`. Parse `comparison.json`, the checked deployment `preview.json` and the output of `node first-job/worker.mjs result demo-1` as JSON. Preserve key order in `savedResult`.

```ts
import { forecastTrial } from "@/server/bring-a-job/forecast-route"

const trial = forecastTrial(query, ownerId, requestId, target)
const review = await trial.prepare({ originalBytes, savedResult, comparison, preview })
```

Use the [target fields and approval checks](README.md#did-the-deployed-calculation-match). An app request ID can contain 1–64 letters, digits, underscores or hyphens and must begin with a letter or digit. The database stores the answer and receipt as text so the JSON key order survives. Protect both columns. Never put a key or secret in the answer. Preparation is local to your app and database.

Only after a separate spending approval for `review.reviewSha256`, recreate the trial and call `await trial.submit(runKey, approvedSha256, originalBytes)` with server-side read and run access. This can incur a charge. Use the original app request ID to check the result even if the caller misses that reply.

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
