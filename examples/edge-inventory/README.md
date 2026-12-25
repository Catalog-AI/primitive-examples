# Download a batch forecast from a later Edge Function invocation

A shop owner requests a CSV for up to 120 stores, closes the tab and comes back later. The app keeps the position of each store and its access rights in Postgres. A separate [TypeScript job](../../jobs/inventory-batch.ts) simulates demand using only a seed, starting stock and trial count per position.

If the calculation fits the request, keep it there. [Supabase background tasks](https://supabase.com/docs/guides/functions/background-tasks) can continue after the response, within [worker limits](https://supabase.com/docs/guides/functions/limits). For longer calculations, save the request before sending it elsewhere. [Temporary files](https://supabase.com/docs/guides/functions/ephemeral-storage) can disappear between invocations.

If the calculation fits in SQL, [save the result with Supabase Queues](../supabase-queues/README.md). The SQL example keeps the data in Postgres and needs no separate compute service.

## Try the request cycle offline

From the repository root on Node 24.24+ on 24.x or 26.15.1+ on 26.x, run

```sh
node --test examples/edge-inventory/report.test.mjs
```

Expect nine passing tests. [The fixture](report.test.mjs) uses Web requests and responses, a mock database client and a simulated Jobs API with [recorded results](../assemble-forecast.test.mjs). It needs no install, account or network. This checks the handler on Node. It doesn't run Deno, Supabase, SQL or a hosted calculation.

Two simultaneous POSTs consume one approval. A fresh handler reads the saved run and returns this private CSV once the result is available.

```csv
position,stock,trials,stockouts,total_shortfall
0,300,100000,49415,1319085
1,300,100000,49423,1324626
```

## Check a saved report in Lovable

The shop owner closed the tab after asking for a forecast. When they come back, can they download the original CSV?

In a React app built with Lovable and [your own Supabase project](https://docs.lovable.dev/integrations/supabase), give them a **Check report** button. It sends one GET for the export ID your app saved before submission. The button can’t start a job.

- If the app saved the run ID, the server can return 202 while the job runs and 200 with the CSV when it finishes.
- If the worker service accepted the job but its reply never reached the app, the server can return 409. Check the saved attempt before doing anything else. A failed job can also return 409.

### Try the panel without a backend

In a development copy of your React 18 or 19 project, put [ReportDownload.tsx](ReportDownload.tsx), [report-reader.ts](report-reader.ts) and [ReportDownload.test.tsx](ReportDownload.test.tsx) together under `src/lib/`. Use the project’s [frontend tests](https://docs.lovable.dev/features/testing#frontend-tests) with Vitest, React Testing Library and jsdom. For a project with those packages already installed, run

```sh
./node_modules/.bin/vitest run src/lib/ReportDownload.test.tsx
```

The 11 tests use fake replies. Try the case where a second user signs in before the first user's CSV arrives. The old file must never appear. If the download was already visible, the link disappears and the old object URL is revoked. **Stop checking** stops just the GET. The worker can finish while the panel is closed.

### Connect a saved export

You supply the authenticated read. Here’s an example for an app with a same-origin route at `/api/inventory` that checks the signed-in session and forwards the request to the [function below](#adapt-an-authenticated-function). The starter leaves that app route to you.

```tsx
import { ReportDownload } from "./lib/ReportDownload";

function readReport(id: string, init: RequestInit) {
  const query = new URLSearchParams({ id });
  return fetch("/api/inventory?" + query, { ...init, mode: "same-origin" });
}

export function SavedReport({ viewerKey, exportId }: {
  viewerKey: string | null;
  exportId: string;
}) {
  return <ReportDownload viewerKey={viewerKey} exportId={exportId} read={readReport} />;
}
```

Pass a non-secret viewer key that changes with the account, workspace or access scope. Pass `null` while resolving the session and on sign-out. The key clears local UI state. The server must still authorize every read and keep Primitive credentials private. Preserve the response status, CSV body, content type and private cache headers. Keep the original ID on a timeout.

For a different UI, [the reader](report-reader.ts) accepts the same `read` function. Render only the current state and call `reset()` on sign-out or when changing reports. You can also [check the job limits in Lovable chat](../../docs/mcp-clients.md#lovable) before connecting a backend.

## Adapt an authenticated function

Review [schema.sql](schema.sql) for a new table. Your trusted backend issues approvals. The Edge Function uses the server-only client to claim an approval and save the returned run ID. That client bypasses row-level security, so [the handler](report.mjs) filters **every** read and write by the verified user ID, export ID and revocation flag. Revoke the row when access ends or the snapshot changes. Never reuse an ID.

From this repository's root, [stage](stage.mjs) one new [function folder](https://supabase.com/docs/guides/functions/quickstart) for inspection. The parent directory must exist.

```sh
node examples/edge-inventory/stage.mjs ./inventory
```

The folder contains `index.ts`, the handler, the CSV assembler and the job manifest. Keep them together as `supabase/functions/inventory/` in your app. Nothing is installed or deployed. Staging refuses an existing folder. Older integrations using `_shared` can keep their imports.

To check the imports before copying, review the files and run the following in this checkout. Deno downloads the public dependencies. This needs no project secrets. Tested with Deno 2.9.10 and `@supabase/server` 1.10.0.

```sh
deno check --no-config --no-lock --node-modules-dir=none ./inventory/index.ts
```

The default entry point can fetch an existing run with `INVENTORY_JOBS_READ` (`read` only). Even if a submit secret exists, a POST for a fresh, approved row returns `503` without claiming its permit. **Only after explicit approval for paid development runs**, stage a new folder with `--with-submit` appended to the command. That entry point also reads `INVENTORY_JOBS_SUBMIT` (exactly `read,run`). Keep credentials in server secrets.

Keep [user authentication and JWT verification](https://supabase.com/docs/guides/functions/auth) on. This wrapper requires an asymmetrically signed user JWT on the Supabase Platform. The trusted approval service needs separate database permissions to insert and revoke rows. The grants in `schema.sql` deliberately limit the function's service role.

Running the function makes real requests. Submissions can consume credit. Use a prepaid development project. The example stops before submission if the estimate or workspace shows a zero rate. The handler contacts `https://primitivesystems.dev` with fresh headers and rejects redirects. Keep your app’s existing browser protections.

1. For real execution, separately review and activate the [batch job](../../docs/inventory.md#reproduce-the-missing-group) in a development project. Creation selects the active version by name. Stop if it could change during submission.
2. On approval, store the authenticated owner UUID and ordered `inputs` array. Keep the reviewed workspace, project, version and bundle digest with it. Set an approved credit ceiling in micro-USD, a short expiry and a fresh `permit_id` UUID. The example checks the estimate and both budgets. The simulated maximum hold is 360 seconds at 100 micro-USD per second, or $0.036. Check current pricing before approving.
3. Save the export UUID in the app before the first request so the owner can reopen the report. POST to the function with `?id=<export UUID>`. The body is ignored. The Idempotency-Key uses the export UUID. Expect `202` after the run ID is saved. GET the same URL later. A `202` means check again later. A `200` returns the CSV after checking every position and rechecking access. These checks can catch omissions and impossible counts. They cannot prove the arithmetic.
4. Check the signed-in session on `401`. Stop on `404` for denied access, `410` for expired content or `503` for a failed check. A `409` needs review. Check the saved attempt, receipt and run state. GET never starts work.

If the app loses the POST reply, **GET the same export ID first**. A saved run needs no new permit. If the Jobs API reply was lost after the permit was claimed, the row has no run ID and GET returns `409`. That permit stays consumed.

Never infer acceptance from a similar run. Only if a first execution is still approved and the original key is still retained may the trusted backend issue a fresh permit on the same unresolved row. Check that the prior attempt has stopped sending first. Repeat the original request with the same ID and scope. A new ID or a replay can incur another charge. Retrieve the result before retention expires.
