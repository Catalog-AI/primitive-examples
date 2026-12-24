# A Next.js report that survives a lost response and a deploy

A merchant enters a stock level, closes the tab and comes back for a private CSV. The Next.js route saves who asked for it and returns a receipt. A TypeScript job computes the report outside the request. There is no queue consumer or storage bucket for this app to run.

This optional recipe uses the [Next.js SaaS Starter](https://github.com/nextjs/saas-starter/tree/6e33e58b1e553a41fe22e6b941a7229a002de361) session, active-user lookup, team memberships and Postgres client. Primitive Systems maintains the example here. It is separate from the upstream template.

**Choose it for computation on small, non-sensitive inputs.** The job receives three integers and an optional choice of file format. It cannot open your database. If the slow step is reading millions of rows, keep a [worker close to that database](../docs/retry-report.md). If you already run containers on Google Cloud, [compare the two operating models and costs](../docs/typescript-cloud-run-jobs.md).

To compare this design with the worker in your app, try the [optional project checklists for Codex and Claude Code](../docs/plugins.md#compare-workers-inside-a-project). The test below works without either client. Before adapting the worker, [check that the CLI can package it](../docs/mcp-clients.md#validate-the-worker-before-deployment).

For a result that goes back into Postgres, the [separate forecast test](../docs/inventory.md#save-a-background-job-result-to-postgres) checks a lost submission reply, concurrent completions, ownership changes and edits during calculation. It uses the JSON job and a disposable table. Use the CSV routes below for a private file.

To show completed reports when an owner returns, try the [optional completion webhook](../docs/completion-webhooks.md). The same test covers delivery before and after the app recovers its receipt. Six concurrent requests leave one completion in PostgreSQL. With the signing secret unset, the page uses the manual status check.

If you need a row for every day, the [daily report test](../docs/daily-inventory.md) keeps each approved closing balance in a separate table. Run `npm run test:daily` in this directory after installation. It checks recovery and shows how [one callback a day](../docs/daily-inventory.md#can-one-cron-invocation-a-day-keep-up) can collect yesterday’s result and submit today’s approved work. No timer is installed. If you're using Railway, [check a saved report without spending credit](../docs/daily-inventory.md#run-a-scheduled-report-on-railway).

## Run the proof locally

Use macOS or Linux, Node 24.20+ on the 24.x line, npm 11 or 12 and a complete PostgreSQL 14+ installation with `initdb`, `pg_ctl` and `psql` on PATH. Run as an ordinary user. Start in the examples repository root.

```sh
cd saas-starter &&
test -f ./proof-app.mjs &&
test -f ./package-lock.json &&
test "$(npm prefix)" = "$(pwd -P)" &&
npm ci --ignore-scripts &&
npm test
```

The [package manifest](package.json) installs [`@primitivesystemsdev/sdk@0.2.0`](https://github.com/primitivesystemsdev/typescript-sdk#install-in-an-application) from npm under the alias `@primitivesystems/sdk`. That lets the routes and the unchanged inventory jobs share one SDK. The local proof needs no CLI or signed archives. The installed SDK runtime and types match the signed 0.2.0 release. The package name, license and archive digest differ.

On a Mac with Homebrew PostgreSQL 17, use `PATH="$(brew --prefix postgresql@17)/bin:$PATH" npm test`. Both CSV runs share one temporary copy of five [hash-pinned files](proof-app.mjs) from GitHub. Each run verifies the files again before building. If you have that revision locally, run `npm test -- /path/to/saas-starter`. CI uses this form with a single shallow Git fetch to avoid hitting the download limit for individual files. The proof builds a minimal Next.js 16 app with those exact auth, database and migration files. It does not start the starter’s billing flow or require a signup.

After the forecast test, the [CSV test](verify.mjs) runs once for a one-row summary and once for all 100,000 simulated months. Each run uses an isolated Postgres cluster on a private Unix socket, fresh signed sessions and the npm SDK. Its [loopback Jobs API](fixture.mjs) calls the actual [inventory report job](../jobs/inventory-report.ts). No hosted job runs. It exercises recovery and access checks, without measuring hosted latency, retention or uptime.

| Step | Expected observation |
| --- | --- |
| Lose the upstream reply immediately after acceptance, then kill Next.js | One report is saved with no provider run ID. |
| Sign back in, load the list and resume | Two submission attempts recover one run. Further repeats use the saved receipt. Changing the stock or file format for the same request returns 409. |
| Restart Next.js again, then finish the simulated run | The original owner can download the same bytes twice. The job wrote one file. |
| Give the ID to another user on the same team | Status and download both return 404 without reading the provider. |
| Return the wrong run, change the bytes without changing file size or revoke membership mid-download | No CSV leaves the server. The test also covers expiration before and during transfer, and the per-user request limit. |
| Save a different report with its own matching size and digest | The app rejects nine invalid files per format with HTTP 503 and accepts the original again. |
| Change the stock in the saved request while the server waits for bytes | The server returns HTTP 404 and withholds the stale report. |
| Rejoin the team and resume the old request from a second tab | The owner gets 404. No new submission reaches the provider. Removing a membership leaves the hourly limit intact. |

## What happens if the user leaves and rejoins?

A submission can succeed just before the response disappears. If removing the user deletes every trace of the request, **Resume request** in an old tab can create another billable run.

[Reserve each request ID](reserve-requests.sql) when inserting its report. The reservation and report commit together. The report holds the inputs, submission key and run ID. Removing the membership deletes that row. The reservation keeps only the request UUID, account ID and creation time. It blocks reuse across memberships and still counts toward the hourly limit. A hard delete of the user row clears its ID from the reservation. Marking the account inactive leaves the ID in place.

The original job may still finish and use credit. Rejoining gives no access to that result. Check with the team before starting a new simulation. Keep the reservation while an old request can be submitted. This example sets no time limit on a retry, so it retains the UUID indefinitely. Define a retention policy before using it in your app.

## Can the right row count hide a missing record?

Run `npm run test:csv` in this directory after setup. The [two-connection example](verify-csv.mjs) compares an ordered database cursor with two PostgreSQL COPY pages. It commits another invoice between pages. The first export repeats an invoice and loses another without changing the byte or row count. The second uses a consistent snapshot and passes. [Check your own export](../docs/csv-completeness.md) before making it downloadable.

## Verify the 100,000-row CSV

For 300 units and seed 41, **One-row summary** produces the following file. The SHA-256 of these two lines, including the final newline, is `1141a7182acad08bed39b618d16870c765cfc764646566bd74faa973498106d2`.

```csv
stock,trials,stockouts,total_shortfall
300,100000,49415,1319085
```

Choose **All 100,000 months** or supply `{"seed":41,"stock":300,"trials":100000,"monthly":true}` to the [report job](../jobs/inventory-report.ts). It sends batches of 1,000 numeric rows to the artifact writer. The columns are `trial,stock,demand,filled,shortfall,remaining`. The file is **2,266,683 bytes** with SHA-256 `4ad1b9b690d836594eed069cf77d27306a7ef80ee8cf0929b807964f23217021`.

The test checks every row, downloads the same file twice after a restart and checks it again after the delivery failures. A shortage occurs in 49,415 months, totaling 1,319,085 units. This agrees with the summary. To run just this case, use `node verify.mjs --monthly` in this directory.

The route buffers a verified file before responding. Its limits are 1 KiB for a summary and 3 MiB for all months. It rejects oversized metadata before asking for bytes. [Compare file delivery and access checks](../docs/private-downloads.md#who-can-read-a-2-mb-report).

## Can the wrong report have a valid digest?

Yes. A successful upload of the wrong CSV can produce a correct size and SHA-256. Try replacing 300 with 301 in the summary above and computing a new digest. The bytes now match their metadata, but the saved request still says 300.

After the SDK checks the bytes, [the inventory validator](app/api/forecasts/validate.ts) checks the requested stock, number of trials, exact header and numeric fields. A summary must have a possible number of shortages and a total within the simulation’s bounds. A monthly file must enumerate every trial in order. The validator checks filled units, shortage and remaining stock against demand on every row. It scans the bounded buffer once.

These checks depend on the [specific job format](../jobs/inventory-report.ts). They cannot tell whether a plausible set of demands came from the right seed. For a general export, [compare the ordered rows with an independent reference](../docs/csv-completeness.md).

## Can resuming an unconfirmed report use credit?

Yes. **Unconfirmed** means the app has no saved run ID. The first attempt may have been accepted even if the last response was a 429. Stop on a limit warning and check with the operator before submitting again.

- **Refresh list** reads the latest 50 saved requests. It can show a receipt saved in another tab. It cannot recover a receipt the app never stored.
- **Resume request** sends the same order again if the app still has no receipt. If the service already accepted it, the same key retrieves the run. If it was never accepted, this can start the first run and use credit. Resume only if starting it is still approved.
- **Run simulation** creates another order. Two tabs with the same stock and format can produce two runs. Match the short reference in the status message to the row. The page uses the full request ID for each action and keeps the service key on the server.

## Submit a background report from Next.js

The [route](app/api/forecasts/route.ts) checks the user’s session and the request origin. It commits a row with a server-generated submission ID before calling Primitive Systems. These excerpts are checked against that route.

```ts
const receipt = await jobs.runs.create(job, {
  input: {
    seed: report.seed,
    stock: report.stock,
    trials: report.trials,
    ...(report.monthly ? { monthly: true } : {}),
  },
  idempotencyKey: "inventory/" + report.submission_id,
});
```

Bind `receipt.id` to the saved request and return 202. If the connection fails before the ID is saved, resume from the same row with the same input and submission ID. A fresh key would describe a new job.

## Deliver the private CSV after a restart

**Job complete** means the calculation finished. Choose **Check CSV** to check whether the service still lists the file. Download and save it before it expires. That check does not start another job.

When you reopen a report, the run can still be successful after the file has disappeared. A known elapsed file or content deadline can explain expiry. A missing file by itself means the CSV is unavailable. Check again or ask the operator to review the original run. If it expired, look for a saved copy. Starting a new simulation can use more credit.

Look up the request using both the request ID and the current user. Check active team membership. Fetch the saved run and require a successful status, the expected job, a single matching output artifact, a valid expiry and a bounded size. The [artifact metadata](../docs/private-downloads.md#which-field-contains-the-sha-256) uses `file.digest` for the SHA-256 of the file. Check the verified bytes against the saved order, then recheck membership and expiry just before responding.

```ts
const bytes = await jobs.artifacts.downloadVerified(file).catch((error) => {
  if (
    error instanceof JobsError &&
    [404, 410].includes(error.status) &&
    expires <= Date.now()
  )
    return null;
  throw error;
});
if (!bytes) return status("expired");
validateInventory(bytes, report);
// Recheck the owner and saved inputs after waiting for the bytes.
const current = await owned(owner, id);
if (
  current?.run_id !== run.id ||
  current.submission_id !== report.submission_id ||
  current.stock !== report.stock ||
  current.trials !== report.trials ||
  current.seed !== report.seed ||
  current.monthly !== report.monthly
)
  return missing();
if (expires <= Date.now()) return expired();
return new Response(new Uint8Array(bytes), {
  headers: {
    ...headers,
    "Content-Type": "text/csv",
    "Content-Disposition": 'attachment; filename="inventory.csv"',
  },
});
```

## What ran on the hosted service?

The proof above exercises the server, signed sessions, real SDK and CSV generator locally. The [separate hosted retry check](../docs/hosted-export.md#observed-on-december-18-2026) used a 200-row sample job. It recorded two attempts, one committed write and an anonymous download denial. A [longer hosted statement test](https://primitivesystems.dev/blog/primitive-vs-vercel-functions) used a deliberate wait to test persistence. Neither timing predicts how long your own simulation will take.

## Add the feature to a development checkout

Upgrading a previous copy of this example? Apply `ALTER TABLE inventory_reports ADD COLUMN IF NOT EXISTS monthly boolean NOT NULL DEFAULT false;` in a reviewed migration and deploy the updated job before enabling the format selector. Older requests keep their summary format. The app omits the optional flag on those submissions so it can recover a lost response with the same input.

Apply [reserve-requests.sql](reserve-requests.sql) once the report table exists and before deploying the updated route. It locks report writes while it reserves existing IDs. It can run again. It cannot recover IDs already deleted. If earlier removals lost records, reconcile outstanding submissions before accepting old retries.

1. For a fresh install, apply [schema.sql](schema.sql) after the starter tables, then [reserve-requests.sql](reserve-requests.sql). The example uses the earliest active membership. For a multi-team product, resolve the current team on the server and restrict the insert to that team. Deleting the membership also deletes its report mappings.
2. Copy [the route](app/api/forecasts/route.ts), [its validator](app/api/forecasts/validate.ts) and [the page and CSS](app/forecasts) to the corresponding paths under `app/`. Keep the starter’s `@/lib/db` and `@/lib/auth` imports. The proof uses `postgres@3.4.11`. Check the starter’s variable names and use a strong server-side `AUTH_SECRET` of at least 32 characters. Set `BASE_URL` to the app’s exact origin without a trailing slash.
3. In a development branch of the app, add `"@primitivesystems/sdk": "npm:@primitivesystemsdev/sdk@0.2.0"` to `dependencies`. Install with the app’s package manager and review the lockfile. If the app already uses `@primitivesystemsdev/sdk@0.2.0` directly, use that import in the copied routes and skip the alias. Keep job source in this separate examples checkout so the starter can retain its own schema dependencies.
4. At the root of a separate examples checkout, use npm 11 and follow the [signed installation guide](https://primitivesystems.dev/docs/install) for `@primitivesystems/cli` and its matching archive SDK. Keep the npm alias in the app only. Run `./node_modules/.bin/primitivectl validate jobs/inventory-report.ts --json`. Check [the manifest](../jobs/inventory-report.json), [the simulation](../jobs/inventory.ts) and the [cost calculation](../docs/typescript-cloud-run-jobs.md). This job has a 1,800-second attempt timeout and allows two attempts. The included small fixture finishes quickly.
5. For an authorized hosted test only, use a development project, [review the CLI deployment plan](https://primitivesystems.dev/docs/cli) and deploy `inventory-report`. Set `JOBS_API_URL=https://primitivesystems.dev` and a server-only `JOBS_API_KEY` with read and run access for that same project. Keep deployment credentials out of the app. Sign in with an active team membership, then open `/forecasts`. Use synthetic inputs.
6. Check the account budget before running. Limit all users together at the project level. The route also admits three new requests per user per rolling hour. A 402 or 429 is a stop signal. Inspect the account or wait for capacity before resuming.

The [download checklist](../docs/private-downloads.md) explains the authorization boundaries. Keep the same database, project and environment across deploys. The page shows the latest 50 requests. Add pagination and a cleanup policy before using it as a permanent history. To roll back, stop new submissions, finish pending downloads, remove the routes and revoke the dedicated key. Preserve needed receipts through their retention window.
