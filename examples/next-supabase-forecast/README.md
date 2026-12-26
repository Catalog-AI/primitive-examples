# Run a stock forecast from Next.js with Supabase Auth

A shop owner wants enough stock for the next four weeks. Give them a quote, show exactly what they're about to run, then let them close the tab. They can sign back in and open the saved link in a fresh session. The example uses twelve weeks of sample sales. Its 90th percentile forecast is **199 units**.

Next.js handles the short requests. A Primitive job computes the forecast outside the HTTP request. Supabase Auth identifies the owner. Postgres stores the proposal and receipt. Checking the result never submits a job.

## Try the calculation and request checks offline

Start with a local copy of the [Next.js starter](https://github.com/vercel/next.js/tree/217d3f3687a4137794e0b8e67ba0c5ac536ad9b3/examples/with-supabase) from the [Supabase quickstart](https://github.com/supabase/supabase/blob/98246072d25f51d0f61ce7e229fab00fab4fb0c0/apps/docs/content/guides/auth/quickstarts/nextjs.mdx). Its manifest tracks `next@latest`. This recipe targets **Next.js 16**, React 19 and Node 24.24+ on the 24.x line. Use the root `app/` layout with `@/*` mapped to `./*` and the existing `lib/supabase/server.ts` helper. Keep the recipe and SDK checkouts outside the app.

Get [the pinned TypeScript SDK](https://github.com/primitivesystemsdev/typescript-sdk/tree/fc89986f7a673adbba8b2076a2131806273d8d9f). From this recipe's directory, adjust the two paths and run the following commands.

```sh
APP=/absolute/path/to/with-supabase
SDK=/absolute/path/to/typescript-sdk
node setup.mjs "$APP" "$SDK"
cd "$APP"
node --test lib/primitive-forecast/routes.test.mts
```

Expect 18 added files. Setup reads local files and verifies the SDK source bytes against the pinned Git blobs. It only adds `app/forecasts`, `app/api/forecasts` and `lib/primitive-forecast`. It refuses existing destinations. It never installs dependencies, changes an environment file or applies SQL.

The tests run the actual sample calculation and the route checks with fake users and handlers. They cover a changed account, signed-out user, unavailable auth service, cross-site POST and fresh sign-in. No credentials, database or hosted run are needed.

## Update an earlier install

If a valid 360-second quote was rejected, compare the two files below with the pinned SDK. The earlier example expected 240 seconds. Merge both fixes together and keep your app's settings, database and existing request IDs. The setup script only installs into fresh directories.

- [forecast-proposal.mts](https://github.com/primitivesystemsdev/typescript-sdk/blob/fc89986f7a673adbba8b2076a2131806273d8d9f/examples/forecast-proposal.mts) checks the first quote.
- [forecast-submit.mts](https://github.com/primitivesystemsdev/typescript-sdk/blob/fc89986f7a673adbba8b2076a2131806273d8d9f/examples/forecast-submit.mts) checks again before the claim.

Both files belong in `lib/primitive-forecast/sdk/`. Reopen any earlier request by its saved link before considering another approval.

## Connect the app

In the app, keep the starter's `noEmit: true` and add `"allowImportingTsExtensions": true` to `compilerOptions` in `tsconfig.json`. Install the server dependencies using the app's package manager. The following commands use npm.

```sh
npm install --save-exact next@16 @primitivesystemsdev/sdk@0.2.3 pg@8 server-only
npm install --save-dev --save-exact @types/pg@8
```

Keep the starter's Supabase URL, publishable key and session proxy. Append the settings from [forecast.env.example](./forecast.env.example) to the app's untracked `.env.local`. The app needs no Supabase service-role key. Set `APP_ORIGIN` to the browser's exact origin with no trailing slash. Use HTTPS except on loopback.

Set `FORECAST_USER_ID` to one existing signed-in test user's UUID. This prevents other users of a starter with open signup from spending your credits. Each route constructs a new server client and calls [Supabase Auth getUser](https://github.com/supabase/supabase/blob/98246072d25f51d0f61ce7e229fab00fab4fb0c0/apps/docs/content/guides/auth/server-side/advanced-guide.mdx). Only the returned user ID scopes the database query. The starter's proxy may redirect signed-out requests to login before the route runs. The client rejects redirects and never retries an approval.

### Save requests in Postgres

Use a disposable Supabase project for the first run. Review and apply `lib/primitive-forecast/sdk/forecast-store.sql` **once** as a migration owner. It requires a new `primitive_example` schema. Keep it out of the Data API's exposed schemas and Realtime. The table has no row policies. Keep direct access private.

Use a dedicated, non-owner login such as `forecast_app` without elevated privileges. After provisioning that login, apply the following grants as the migration owner. Keep browser roles out of this schema.

```sql
REVOKE ALL ON SCHEMA primitive_example FROM PUBLIC, anon, authenticated;
REVOKE ALL ON primitive_example.primitive_forecast_requests FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA primitive_example TO forecast_app;
GRANT SELECT, INSERT (id, owner, proposal), UPDATE (state, run_id)
  ON primitive_example.primitive_forecast_requests TO forecast_app;
```

Set `FORECAST_DATABASE_URL` to the primary's [transaction pooler connection](https://supabase.com/docs/guides/database/connecting-to-postgres#pooler-transaction-mode) with this login. Use your pooler's hostname and a trusted CA bundle for TLS verification. The sample URL shows a certificate file path. Use the runtime's trusted roots if they already cover your endpoint. Each warm Node process reuses a dedicated `pg` pool of at most two connections. Queries use unnamed statements, autocommit and the default `READ COMMITTED` isolation. No transaction spans a network call to the worker.

### Choose the worker and price limit

The hosted path requires an active `forecast` job. Review the pinned [job](https://github.com/primitivesystemsdev/typescript-sdk/blob/fc89986f7a673adbba8b2076a2131806273d8d9f/examples/forecast/jobs/forecast.ts) and [offline bundle check](https://github.com/primitivesystemsdev/typescript-sdk/tree/fc89986f7a673adbba8b2076a2131806273d8d9f/examples/forecast#check-the-bundle-before-you-deploy). Deploy the reviewed job separately to an isolated development project. Check the active version in [Jobs](https://primitivesystems.dev/console/jobs). The recipe expects 120 seconds per attempt and two attempts.

Copy the workspace, project, environment and active version IDs into the server settings. Give the quote and result key only `read`. Give the submission key `read,run` for that same target. Set `JOBS_API_URL` to the exact trusted API origin for these keys, with no path or trailing slash. The SDK needs this setting on the server. Set a per-request limit you accept. The default is zero. For two 120-second attempts the estimate includes 60 seconds of overhead each. That gives 360 seconds and a maximum hold of 36000 micro-USD ($0.036000) at 100 micro-USD per second. Check the actual quote before approving. Each new quote creates a separate request, so use a project spending limit as well.

## Check it in two sessions

1. Run `npm run build` with the starter’s default Turbopack bundler, then `npm run start`. The imports here use `.mts` files. Sign in as the configured user and open [the forecast page](http://localhost:3000/forecasts).
2. Select **Get a quote**. The server checks the target, version and price, saves the input, and reads it back. Inspect the destination, input, price and credit limit. Copy the saved link. An unclaimed request expires after 15 minutes.
3. Only select **Approve forecast** if you intend to spend credit. One atomic Postgres update claims the request. Only the winning request can submit. The estimate reserves nothing. Price or version changes can still occur between the check and submission.
4. Close the tab. Sign in as the same owner in another session on this host, open the saved link and select **Check result**. Read again after a few seconds if necessary. Expect 199 units. Try the link as another account and confirm no result is returned.

If the approval reply is lost, keep the same link. A pending approval may still be in flight. A persistent `submission_unknown` may mean the job ran and used credit. [Reconcile it](https://github.com/primitivesystemsdev/typescript-sdk/blob/fc89986f7a673adbba8b2076a2131806273d8d9f/examples/forecast/routes.md#before-spending-credit) before creating another request. Saved rows are never purged automatically. Set a retention policy before using real data.
