# A Next.js report that survives a lost response and a deploy

A merchant enters a stock level, closes the tab and comes back for a private CSV. The Next.js route saves who asked for it and returns a receipt. A TypeScript job computes the report outside the request. There is no queue consumer or storage bucket for this app to run.

This optional recipe uses the [Next.js SaaS Starter](https://github.com/nextjs/saas-starter/tree/6e33e58b1e553a41fe22e6b941a7229a002de361) session, active-user lookup, team memberships and Postgres client. Primitive Systems maintains the example here. It is separate from the upstream template.

**Choose it for computation on small, non-sensitive inputs.** The job receives three integers and cannot open your database. If the slow step is reading millions of rows, keep a [worker close to that database](../docs/retry-report.md). If you already run containers on Google Cloud, [compare the two operating models and costs](../docs/typescript-cloud-run-jobs.md).

To compare this design with the worker in your app, try the [optional project checklists for Codex and Claude Code](../docs/plugins.md#compare-workers-inside-a-project). The test below works without either client.

## Run the proof locally

Use macOS or Linux, Node 24.20+ on the 24.x line, npm 11 and a complete PostgreSQL installation with `initdb`, `pg_ctl` and `psql` on PATH. Run as an ordinary user. Start in the examples repository root.

```sh
cd saas-starter
npm ci --ignore-scripts
npm test
```

On a Mac with Homebrew PostgreSQL 17, use `PATH="$(brew --prefix postgresql@17)/bin:$PATH" npm test`. The test reads five [hash-pinned files](proof-app.mjs) from the starter on GitHub. To use a local checkout of that revision instead, run `npm test -- /path/to/saas-starter`. It builds a minimal Next.js 16 app with those exact auth, database and migration files. It does not start the starter’s billing flow or require a signup.

[The test](verify.mjs) uses an isolated Postgres cluster on a private Unix socket, fresh signed sessions and the [real SDK release](https://primitivesystems.dev/releases/0.2.0/manifest.json). Its [loopback Jobs API](fixture.mjs) calls the actual [inventory report job](../jobs/inventory-report.ts). No hosted job runs. It exercises recovery and access checks, without measuring hosted latency, retention or uptime.

| Step | Expected observation |
| --- | --- |
| Lose the upstream reply immediately after acceptance, then kill Next.js | One report is saved with no provider run ID. |
| Sign back in, load the list and resume | Two submission attempts recover one run. Further repeats use the saved receipt. Different stock for the same request returns 409. |
| Restart Next.js again, then finish the simulated run | The original owner can download the same bytes twice. The job wrote one file. |
| Give the ID to another user on the same team | Status and download both return 404 without reading the provider. |
| Return the wrong run, change the bytes without changing file size or revoke membership mid-download | No CSV leaves the server. The test also covers expiration and the per-user request limit. |

For 300 units, the CSV contains one data row. The SHA-256 of these two lines, including the final newline, is `1141a7182acad08bed39b618d16870c765cfc764646566bd74faa973498106d2`.

```csv
stock,trials,stockouts,total_shortfall
300,100000,49415,1319085
```

## Submit a background report from Next.js

The [route](app/api/forecasts/route.ts) checks the user’s session and the request origin. It commits a row with a server-generated submission ID before calling Primitive Systems. These excerpts are checked against that route.

```ts
const receipt = await jobs.runs.create(job, {
  input: {
    seed: report.seed,
    stock: report.stock,
    trials: report.trials,
  },
  idempotencyKey: "inventory/" + report.submission_id,
});
```

Bind `receipt.id` to the saved request and return 202. If the connection fails before the ID is saved, resume from the same row with the same input and submission ID. A fresh key would describe a new job.

## Deliver the private CSV after a restart

Look up the request using both the request ID and the current user. Check active team membership. Fetch the saved run and require a successful status, the expected job, a single matching output artifact, a valid expiry and a bounded size. The last lines check the bytes and the owner again before returning a download.

```ts
const bytes = await jobs.artifacts.downloadVerified(file);
// The user may have left the team while the service was sending the file.
if ((await owned(owner, id))?.run_id !== run.id) return missing();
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

1. Review [schema.sql](schema.sql) and add it as a migration after the starter tables. The example uses the earliest active membership. For a multi-team product, resolve the current team on the server and restrict the insert to that team. Deleting the membership also deletes its report mappings.
2. Copy [the route](app/api/forecasts/route.ts) and [the page and CSS](app/forecasts) to the corresponding paths under `app/`. Keep the starter’s `@/lib/db` and `@/lib/auth` imports. The proof uses `postgres@3.4.11`. Check the starter’s variable names and use a strong server-side `AUTH_SECRET` of at least 32 characters. Set `BASE_URL` to the app’s exact origin without a trailing slash.
3. Follow the [signed SDK installation](https://primitivesystems.dev/docs/install) in a development branch. Inspect changes to the dependency lock. The app only imports the SDK. Keep job source in this separate examples checkout so the starter can retain its own schema dependencies.
4. In the examples root, install the same verified tools and run `./node_modules/.bin/primitivectl validate jobs/inventory-report.ts --json`. Check [the manifest](../jobs/inventory-report.json), [the simulation](../jobs/inventory.ts) and the [cost calculation](../docs/typescript-cloud-run-jobs.md). This job has a 1,800-second attempt timeout and allows two attempts. The included small fixture finishes quickly.
5. For an authorized hosted test only, use a development project, [review the CLI deployment plan](https://primitivesystems.dev/docs/cli) and deploy `inventory-report`. Set `JOBS_API_URL=https://primitivesystems.dev` and a server-only `JOBS_API_KEY` with read and run access for that same project. Keep deployment credentials out of the app. Sign in with an active team membership, then open `/forecasts`. Use synthetic inputs.
6. Check the account budget before running. Limit all users together at the project level. The route also admits three new requests per user per rolling hour. A 402 or 429 is a stop signal. Inspect the account or wait for capacity before resuming.

The [download checklist](../docs/private-downloads.md) explains the authorization boundaries. Keep the same database, project and environment across deploys. The page shows the latest 50 requests. Add pagination and a cleanup policy before using it as a permanent history. To roll back, stop new submissions, finish pending downloads, remove the routes and revoke the dedicated key. Preserve needed receipts through their retention window.
