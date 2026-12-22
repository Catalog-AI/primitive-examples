# A 28-day forecast beside Open SaaS analytics

[Wasp runs its PgBoss executor in the web server](https://wasp.sh/docs/features/jobs). A queued calculation can still block requests. This example keeps the queue, moves one pure calculation onto a Node worker thread, and saves the result in Postgres. A second, optional path compares the same calculation on a remote worker.

[The existing hourly analytics job](https://github.com/wasp-lang/open-saas/blob/wasp-v0.26-template/template/app/src/analytics/analytics.wasp.ts) stays intact. Its live reads and updates belong in the application. This separate feature uses **only synthetic daily unit counts**. It makes no claim about the starter's performance. For this short calculation, keep the local thread unless measurements on your own workload justify the extra service.

This independent example is maintained by Primitive Systems. It applies to [Open SaaS at 5bcfcd9](https://github.com/wasp-lang/open-saas/tree/5bcfcd949120161fb8d7accba466076efe4309d2). You fetch the template separately. Keep its [MIT notice](https://github.com/wasp-lang/open-saas/blob/5bcfcd949120161fb8d7accba466076efe4309d2/LICENSE) with copies. Check its dependencies’ separate terms, including [ApexCharts](https://github.com/apexcharts/apexcharts.js/blob/v5.10.1/LICENSE), before using or distributing the app.

## Check the calculation first

Use Node 24.20+ within 24.x for the standalone checks. The app below requires **24.22.1+**. From this directory run

```sh
test -f ./jobs/demand-forecast.ts &&
test -f ./package-lock.json &&
test "$(npm prefix)" = "$(pwd -P)" &&
npm ci --ignore-scripts &&
npm test
```

These checks install the SDK even if you plan to apply only the local variant. If your dependency policy requires seven days, check the SDK date below. You can apply the local variant without installing this example’s dependencies.

The tests use one thread, the actual job module and a loopback HTTP simulator that loses the first receipt. No account or remote execution is needed. With a separately installed, verified `primitivectl` 0.2.0, run `primitivectl validate jobs/demand-forecast.ts --json` here for an offline build using the pinned esbuild.

[The calculation](jobs/model.ts) draws 250,000 four-week totals. Each simulated weekday samples the corresponding weekday from the four synthetic weeks. The UTC day determines the seed. For 2026-12-21 the median is 2,904 units and the 90th percentile is 2,925. This illustrates CPU isolation and repeatability. It ignores trends and correlations and has no forecasting accuracy guarantee.

## Apply to a clean app

Use [Wasp CLI](https://wasp.sh/docs/quick-start) 0.26.2, npm, Node 24.24.0 and a scratch directory. The CLI and its platform packages cleared the starter’s seven-day release policy on December 21, 2026 at 14:04 UTC. Keep the policy in place. The script checks the three files it may edit against the released template. It refuses an existing forecast directory. Review the script before running it. From this example directory run

```sh
test -f ./apply.mjs &&
example="$PWD" &&
work="$(mktemp -d)" &&
git clone --branch wasp-v0.26-template --depth 1 https://github.com/wasp-lang/open-saas.git "$work/open-saas" &&
test "$(git -C "$work/open-saas" rev-parse HEAD)" = 5bcfcd949120161fb8d7accba466076efe4309d2 &&
app="$work/open-saas/template/app" &&
node apply.mjs "$app" &&
git -C "$app" status --short &&
git -C "$app" diff &&
(cd "$app" && wasp install && wasp compile) &&
(cd "$app/.wasp/out/server" && npm run bundle)
```

Review the new files under `src/forecast/` separately. The default Git diff omits untracked files. The default forecast has no Primitive client or hosted button. It adds a route, two operations, one scheduled checker, a ticket model and a relation to User. New source is under `src/forecast/`. The script copies the same model used by the job. Reapply to a fresh checkout after changing the source.

### PostgreSQL proof without a running app

The default proof uses only the compiled app’s dependencies and Node 24. You can skip the standalone install and checks. The optional hosted proof also needs the standalone checks above to build the job used by its simulator.

With PostgreSQL 17 tools (`initdb` and `pg_ctl`) on PATH, run this as a non-root user after compiling the app.

```sh
node "$example/test/postgres.mjs" "$app"
```

The proof starts its own temporary loopback cluster and pushes the generated Prisma schema there. It uses the app's generated Prisma client and pg-boss 8.4.2. It exercises concurrent requests, queue processing, per-owner results and revocation. The optional build also checks lost replies across a Prisma reconnect, a stale lease, revoked access during collection and recovery on the original target. Its service is simulated locally. The test invokes the store directly, outside Wasp's HTTP/auth stack. It does not migrate a development database. Wasp can warn about an unverified database during compile.

### Use the page

Set up the starter's normal development environment and a disposable app database. From its app directory review and run `wasp db migrate-dev` and `wasp start`. Sign in with a development admin and open `/admin/forecast`. Start a local forecast. A second click on the same UTC day returns to the same ticket. Only its current admin owner can read or recheck it. The page lists the latest 14 tickets. A live server is needed for the scheduled check.

To check the application boundary, use separate test accounts on the disposable app. Request a local forecast twice as the same admin. Check that only one ticket appears for that day. A second admin should see an empty list. After removing the first admin’s role, refresh the page and check that the list is inaccessible.

We tested those operations through the generated development server with synthetic accounts and PostgreSQL 17. Two concurrent requests produced one ticket. Anonymous and non-admin requests failed, and the second admin could neither read nor recheck the first admin’s forecast. The first admin lost access after revocation. The local build refused a hosted request. This check used HTTP without a browser or an external service.

### Before a production build

The starter uses a development-only email sender. Wasp rejects `wasp build` while `src/server/emailSender.wasp.ts` selects `Dummy`. Follow the [starter’s email setup](https://docs.opensaas.sh/guides/email-sending/) for your own deployment. The example leaves that file alone. Configure the web client’s `REACT_APP_API_URL` for your own server when building the frontend. Keep service credentials on the server.

## Optional remote comparison

Use `node apply.mjs "$app" --hosted` **instead of** the default apply on a fresh checkout. Run the standalone checks, then repeat the app install, compile and PostgreSQL proof. This variant pins `@primitivesystemsdev/sdk@0.2.0`. The starter's seven-day npm release-age policy can delay installing a new package. SDK 0.2.0 was published on December 20, 2026 UTC and becomes eligible by December 27, 2026 at 23:52 UTC. Respect the starter’s policy. The local variant remains usable.

This optional adapter is maintained here as a Primitive example. It remains off unless the server opts in. Use only a reviewed deployment of `jobs/demand-forecast.ts` and its matching manifest. Keep the job source under `jobs/` in this directory for the CLI. Configure the following in the server environment only.

| Variable | Value |
| --- | --- |
| `FORECAST_HOSTED` | `enabled` |
| `JOBS_API_URL` | Approved HTTPS API origin without `/v1` |
| `JOBS_API_KEY` | Project credential with read and run access only |
| `FORECAST_WORKSPACE_ID`, `FORECAST_PROJECT_ID`, `FORECAST_ENVIRONMENT` | Exact expected service identity |
| `FORECAST_VERSION_ID` | Approved active version of `demand-forecast` |

The page asks the admin to confirm a hosted run. The server checks admin access and the requested method. A direct action call can skip the browser prompt. The service can charge for attempts, including failures. The job allows two attempts of 60 seconds each. Only the seed, synthetic units and a random operation key cross the application boundary as job data. No customer identifiers, live queries or database credentials are required in the job.

## Recovery and removal

1. The action writes a unique owner/day/method ticket with its snapshot and target before requesting a queue wake-up. A minute schedule covers missed wake-ups. Each invocation claims one due row for two minutes. Concurrent checks and late responses must match the current lease.
2. A missing receipt retries the same input and `forecast:<ticket UUID>` key against the original target. It relies on the service retaining that key. The adapter checks identity and active version before submission and checks the returned job and version. Activation can race the POST. A mismatch stops collection and still might incur a charge. Keep the approved version active while receipts are outstanding.
3. After the receipt is saved, checks fetch the known run. A shape and seed check guards the output. The final database update also checks ownership, current admin access, snapshot, target and claim. This limits application writes. It cannot prevent all repeated computation or prove a remote result correct.
4. Transient errors leave the lease to expire. Ten checks without completion, a changed target, revoked access or a terminal failure stop automatic progress. Restore the original configuration and access, then use **Recheck original request**. Rechecking a terminal failed run does not launch a replacement. Inspect unresolved tickets before deleting them or changing the model.

This is a low-volume example. Compare API responsiveness and whole-job time under identical load before adopting it. A local thread shares host CPU and may recompute after an exit. The hosted path adds startup, polling, retention and cost constraints. Never put secrets or customer data in this fixture.

To remove the feature, stop new submissions, let pending work settle, and remove the checker schedule using the installed pg-boss version's `unschedule("checkForecastJob")` during controlled maintenance after stopping old workers. Revert the forecast changes and review a separate migration for retained ticket data. Revoke any dedicated service credential when no longer needed.
