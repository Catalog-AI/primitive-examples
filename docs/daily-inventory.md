# How do I recover missed daily reports when a cron job runs twice?

Keep one approved closing balance per owner and day in Postgres. For a single shared stock series, [limit approvals to one per team](#can-a-new-owner-accidentally-submit-the-same-report-again). Use the same submission key whether a trigger arrives twice, the first response disappears or a deployment interrupts the request. Build the CSV from the full calendar range so a missing date stays visible.

Imagine a store closes with 300 units on Saturday, 299 on Sunday and 302 on Monday. The reporting service is down over the weekend. Reading current stock on Monday gives you 302. You can recover all three forecasts only if the application saved each closing balance independently.

## Try the failure locally

Use Node 24.20+ on the 24.x line, npm 11 or 12 and PostgreSQL with `initdb` and `pg_ctl` on your path. Run as an ordinary user on macOS or Linux. Start at the repository root.

```sh
cd saas-starter &&
test -f ./verify-daily.mjs &&
test -f ./package-lock.json &&
test "$(npm prefix)" = "$(pwd -P)" &&
npm ci --ignore-scripts --no-fund --no-audit &&
npm run test:daily
```

The [test](../saas-starter/verify-daily.mjs) runs a private, temporary Postgres cluster, the [starter’s npm SDK alias](../saas-starter/README.md#run-the-proof-locally) and the [TypeScript simulation](../jobs/inventory.ts). A loopback HTTP fixture stands in for the provider. After installation the test needs no network access beyond loopback, cloud account, timer or API key.

Twelve callers try to submit Saturday's job. The fixture accepts it and closes the connection before the app receives its receipt. The worker finishes. The test reconnects to Postgres and advances the lease deadline to simulate a retry. The app reuses the key and gets the existing run ID. A separate read checks the result. Sunday's and Monday's jobs follow.

Expect **four submission requests, three accepted jobs, three saved rows** for that scenario.

```csv
date_utc,stock,trials,stockouts,total_shortfall
2024-03-09,300,100000,49415,1319085
2024-03-10,299,100000,50603,1369688
2024-03-11,302,100000,47046,1221446
```

Each row simulates 100,000 months with the same seed. The stockouts column counts months with demand above the closing balance. Total shortfall sums the unfilled units. These figures describe a toy demand model. Use SQL for a simple stock export. Consider a background job when the calculation itself outlasts a request.

## Connect an existing trigger

[Vercel Cron](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs#cron-job-delivery-and-idempotency) can deliver the same invocation twice or miss one. [Kubernetes CronJobs](https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/#job-creation) also need idempotent work. Treat a callback as a chance to check outstanding dates. Your existing application controls the schedule. The optional [Vercel Cron handler](#how-do-i-call-this-from-vercel-cron) runs only when you wire it into your app. The example sends no email.

Apply the optional [table](../saas-starter/daily-inventory.sql) to a development database after the [SaaS Starter](../saas-starter/README.md) user and team tables exist. Keep the [server functions](../saas-starter/daily-inventory.mjs) and [job manifest](../jobs/inventory.json) together. The example covers one stock series per owner membership and uses completed UTC dates. Each date represents the day the stock was measured, even if a retry arrives next week.

1. When your source closes a day, call `approveDay(sql, { ...who, date, units, target })` inside the same transaction that saves the approved snapshot. Pass its transaction handle as `sql`. Repeating the same approval under the same membership is safe. Changing the units or target for an approved date fails. If you lost the snapshot, recover it from the original records before approving it.
2. Commit each approval before starting a provider call. Use a regular Postgres client for the authenticated callback below so you don’t hold a transaction open during network requests.
3. After a later invocation reports ready, call `dailyReport(sql, who, from, through)` on a signed-in owner's download request. A successful receipt alone cannot release a report. `dailyReport` returns a CSV only when every requested date has a settled success from the same project, environment and model digest.

### Run a scheduled report on Railway

Use a separate [Railway cron service](https://docs.railway.com/cron-jobs) for this command. Leave your web service running. Start in development with the table and approvals above. Try `npm run test:daily` in `saas-starter` first. That test uses a temporary Postgres database and a simulated provider.

Keep the [service root](https://docs.railway.com/deployments/monorepo) at the repository root so the command can load `jobs/inventory.json`. Use Node 24.24+ on 24.x. Set the build command to `npm ci --prefix saas-starter --ignore-scripts` and the [restart policy](https://docs.railway.com/deployments/restart-policy) to **Never**.

Set two server variables. Use `POSTGRES_URL` for the database with the approved rows. Set `INVENTORY_WINDOW` to JSON like this, replacing the IDs and dates with values from your server's records. Choose 1 to 31 consecutive completed UTC days.

```json
{"who":{"user":7,"team":11,"membership":23},"from":"2024-07-05","through":"2024-07-05"}
```

Start with this read-only command. It needs no Primitive key.

```sh
node saas-starter/railway.mjs
```

The [command](../saas-starter/railway.mjs) reads Postgres, closes the connection and prints a single state. Both `pending` and `ready` exit 0. Only `ready` means every day has a result. Other states exit 1. Check the configuration, current membership and approved days before going further.

**The following command can spend credit.** Get approval for the project, window, schedule and budget before enabling it. Set `JOBS_API_URL` to `https://primitivesystems.dev`. Keep that project's `JOBS_API_KEY` in the service's private variables. Then use this start command.

```sh
node saas-starter/railway.mjs --advance-approved
```

Each invocation calls `advanceSchedule` once. It can collect a finished report and start the next approved day. The date range stays fixed. Change it only after reviewing the next approvals. Railway skips a scheduled run if the previous one is still running.

If you see `unconfirmed`, a run may already exist. Pause the schedule, keep the original row and submission key, and wait for the 90-second lease to expire. Read the same window without the flag. A database read cannot settle a lost provider reply. To recover it, use the original approval and key on the next authorized invocation. Never create a new row just to retry.

## How do I call this from Vercel Cron?

What if two callbacks arrive for the same day? Try `npm run test:daily` in `saas-starter` first. The [test](../saas-starter/verify-daily.mjs) sends two simultaneous requests to [the handler](../saas-starter/cron.mjs) against the same Postgres rows. Only one job starts. It also drops a reply after acceptance and recovers the original job on a later callback. The test simulates delivery and the job service. It installs no schedule.

In a Next.js App Router project, put the helper beside `daily-inventory.mjs` on the server. This example route assumes the server directory is at the project root.

```js
// app/api/cron/route.js
import { cronTick } from "../../../server/cron.mjs"
import { loadInputs } from "../../../server/report-config.js"

export const runtime = "nodejs"

export function GET(request) {
  return cronTick(request, process.env.CRON_SECRET, loadInputs)
}
```

Implement `loadInputs` in your app. Return `{ sql, jobs, who, from, through }` using the stored approvals and date range described here. Start with the oldest unsettled date. Keep the database client, membership and job configuration on the server. Never load them from a query string. The helper authenticates the request before calling this function.

[Vercel Cron](https://vercel.com/docs/cron-jobs/manage-cron-jobs) sends a GET with a bearer token. Set `CRON_SECRET` to a randomly generated value of at least 16 visible ASCII characters without spaces. Keep it separate from your job key. Use the exact path without a redirect or query string. If you choose one callback a day at 07:00 UTC, the entry in the `crons` array in `vercel.json` is `{"path":"/api/cron","schedule":"0 7 * * *"}`. A production callback can start paid work. Confirm the approved range and budget before enabling it.

| Reply | Next step |
| --- | --- |
| 202 `pending` | Check again on a later invocation. Another request may already hold the lease. |
| 200 `ready` | Let the signed-in owner request the CSV through the app. The callback returns no file. |
| 409 `missing`, `unavailable` or `review` | Check for a missing approval, changed access or a day requiring investigation. |
| 503 `unconfirmed` | Check the saved state. The next callback uses the same request key. |
| 400, 401 or 405 | Fix the path, bearer token or HTTP method. No job was submitted by this request. |

Monitor the [report deadline](#why-did-cron-succeed-when-todays-report-is-missing) independently. A 202 can be a successful delivery of the callback while the report is still incomplete.

## Can I correct the closing balance after approval?

Keep the approved row intact. In the example, 300 units produce 49,415 stockouts and 299 produce 50,603. Editing Saturday’s balance to 299 between callbacks could attach the 300-unit result to the wrong input. The database rejects that edit even if it bypasses `approveDay`. It also protects the approved owner, date, destination, submission key and timestamp. A callback can still take a lease, bind a run once and save its result once.

For a correction, stop delivery of the affected report. Reconcile the original run and record a separately approved revision in your application. By default each membership can approve a date once. Deleting and recreating a row loses the original request key and can submit more work.

**Upgrading an existing table.** Check saved rows against the original approvals and receipts. If the table lacks `cost_micro_usd`, apply the `ALTER TABLE` and `CREATE OR REPLACE FUNCTION` statements from [daily-inventory.sql](../saas-starter/daily-inventory.sql) together in a migration before updating the worker. Include the final `CREATE TRIGGER` only if the trigger is missing. Historical outcomes stay readable with an unknown amount. The trigger protects future updates. Restrict direct writes to the application and keep membership deletion in the access removal flow.

## Can a new owner accidentally submit the same report again?

**Yes.** A submission key belongs to an approval. The default table allows each owner membership to approve the same UTC date independently. After a lost reply, another owner sees `missing` even when the first job is running. A new approval generates a new key.

The local test loses a reply after acceptance and tries a second owner in two isolated schemas. Both use the same simulated provider. The second owner starts with no access to the first owner's CSV.

| Policy | Second approval | Accepted runs for that day |
| --- | --- | ---: |
| One per membership | Allowed, even during the first lease | 2 |
| One per team | Rejected, even after removing the first owner | 1 |

If your team owes exactly one closing balance a day, apply [the optional team rule](../saas-starter/daily-inventory-team.sql) after the base table. Pause approvals and backfills first. From `saas-starter`, use your development database name in place of `inventory_dev` and run the migration as one transaction.

```sh
psql -X --dbname=inventory_dev -v ON_ERROR_STOP=1 --single-transaction -f daily-inventory-team.sql
```

The migration locks writes while it copies existing dates. Two surviving approvals for one team and date abort the migration. Reconcile them before proceeding. Keep the old records intact. **Previously deleted approvals leave no date to copy.** Block backfills for dates with incomplete history until you can reconcile them. Installing the rule cannot recover a lost key.

The trigger writes just the team ID and date to a separate table in the same transaction as the private approval. If the source write rolls back, the date stays free. A conflict on `daily_inventory_team_dates_pkey` (SQLSTATE `23505`) means stop and review. Keep this check on the server. Never use a conflict to grant access to the original run.

The date stays claimed after membership removal, even if the job never started. Deleting the team clears its dates. Use the rule only if your retention policy permits keeping that record and a team has a single stock series. Keep the default for independent reports. For multiple stores or revisions, include the store or revision in both tables’ keys. To retire this rule, stop new approvals, reconcile open days and keep the date history until a replacement check is active.

For a planned handoff, reconcile outstanding dates while the original owner still has access. Have a continuing workspace owner issue a separate server key for the same project and environment. Switch the server and verify it can read an existing run. A new server key does not transfer application approvals. If access must end immediately, revoke it and hold unresolved dates for review.

## Can one cron invocation a day keep up?

For a shorter deadline, [compare one scheduled command with separate submission and collection](../worker-pilot/README.md#can-a-two-minute-schedule-meet-an-eight-minute-deadline). Include the delay before the first callback and the wait to read the final result.

**A daily callback can keep up when it arrives after each run finishes and before the output expires.** Each date needs a submission and a separate read. A single call to `catchUpOnce` does just one of those steps. With one new date every day, that pace falls behind even when every run succeeds.

Use `advanceSchedule` for a daily trigger. It checks the earliest unfinished date. If the first step reads a saved run ID and collects a successful result, the second step can submit the next approved date. The [local test](../saas-starter/verify-daily.mjs) exercises this sequence.

| Callback | Result saved | New submission |
| --- | --- | --- |
| First | None | April 1 |
| Second | April 1 | April 2 |
| Third | April 2 | April 3 |
| Follow-up with no new approval | April 3 | None |

### What if the reply gets lost?

Suppose a run starts at 00:10 UTC, finishes at 00:11 and has one day of content retention. The app never receives the first reply. A [same-key retry](field-guide.md#what-happens-when-the-server-loses-the-response) at 00:10 the following day recovers a receipt marked `succeeded`. That leaves **one minute** to collect the result. The receipt contains neither the calculation nor the final charge.

When the first step recovers a finished receipt, `advanceSchedule` saves the run ID and uses its second step to read that same run immediately. It checks access again, verifies the settlement and validates the output. The next approved date waits for another invocation. If the read fails, keep the ID and retry the read after the lease ends. An expired result cannot be recovered by submitting the same key again.

Allow time for a delayed callback and another attempt before expiry. Schedule an extra check to catch up after recovery, a missed callback or a slow run. Keep checking until the final result is saved. Alert on the oldest unfinished date while there is time to act.

Start the window at the oldest date you still owe. Include up to 31 consecutive closed days. Keep the window anchored across restarts. Sliding it forward can hide a gap. A missing, busy, expired or failed first date blocks later submissions in this helper. Inspect the returned days before scheduling another invocation. Use `catchUpOnce` for a more frequent trigger that can process other approved dates around a missing day.

Budget for up to two steps and one logical submission per invocation. The SDK can retry the same request. Each step can require several HTTP calls. Set request timeouts and leave enough time for the callback to finish. Never wait in a loop for a running job.

```js
import { advanceSchedule } from "./daily-inventory.mjs";

// Called by your server after authenticating its trigger and loading who.
export async function reportStep(sql, jobs, who, from, through) {
  const result = await advanceSchedule(sql, jobs, who, from, through);
  if (!result) return { state: "unavailable" };
  if (result.csv) return { state: "ready" };
  if (result.reason) return { state: "review", reason: result.reason };
  const open = result.days.filter((d) => d.state !== "succeeded");
  return { state: "incomplete", open };
}
```

Authenticate the trigger in your application. Derive `who` with integer `user`, `team` and `membership` IDs from server records. The queries require a current owner. Keep the Jobs client in that server with a fixed API origin and a read-and-run key. Never take a key, approved price, destination or run ID from the callback. Only stock, seed and trial count go into the job input. Use non-sensitive values.

## Why did cron succeed when today's report is missing?

Five successful launches can still miss the morning meeting. Suppose the depot owes June 1 through June 6. A command that saves one day at a time, oldest first, can save five valid reports and still leave June 6 unfinished. If the import never arrives, an empty queue can also produce a successful exit.

**Check the promised date in Postgres before the deadline.** Run this check separately from the worker so a missed launch cannot silence the warning. Derive the expected closing date from the customer’s calendar. Using the latest date in the table hides missing imports.

```js
import { checkDailyDeadline } from "./daily-inventory.mjs";

export async function checkDelivery(sql, who, start, due) {
  const result = await checkDailyDeadline(sql, who, start, due);
  if (!result) return { state: "unavailable" };
  return {
    state: result.due.state,
    earlier: result.olderOpen,
    exportReady: result.rangeReady,
    review: result.review,
  };
}
```

The check only reads the application database. It requires the same server-authorized owner as the report. Alert on missing access, a failed check or a due state other than `succeeded` while there is still time for a retry. Five launches at 01:30 through 05:30 UTC leave only 30 minutes after the last start. Two 18-minute attempts cannot fit before 06:00.

If customers can use each day independently, call `advanceSchedule(sql, jobs, who, due, due)` for the approved day they need first. Keep checking for its result. Budget for older work separately. If customers need a complete range, keep the original order and resolve the first gap.

Run `npm run test:daily` in `saas-starter`. The June 6 test shows `waiting` even after the simulated provider finishes. Once the application verifies and saves the result, June 6 shows `succeeded`, all five earlier dates stay open and the combined CSV stays unavailable.

On [Render Cron](https://render.com/docs/cronjobs), a scheduled start waits for a running job. Clicking **Trigger Run** cancels the active run. Check for work in progress before intervening. On [Cloud Run Jobs](typescript-cloud-run-jobs.md#what-if-the-launch-response-gets-lost), a launch response still leaves the execution outcome to check.

## What to check before spending credit

Build `target` from a reviewed deployment in development. It contains `workspaceId`, `projectId`, `environment`, `versionId`, the deployed bundle's SHA-256 `digest` and the approved `maximumCreditMicroUsd` for one day. Check the [live limits](https://primitivesystems.dev/limits) and the estimate for that deployment.

For the example, two attempts of 120 seconds each with 60 seconds of overhead each reserve 360 seconds. At 100 microdollars per second, the maximum hold is **$0.036 per day** or **$0.108 for three days**. Actual charges depend on usage. Limit aggregate spend and concurrency across callers separately. Pause submissions while changing the active deployment or price. The checks happen before submission, and a change during a request can still start billable work. A mismatched receipt stops adoption.

## How much credit did those three reports use?

The local test sends four requests for three runs. Each run settles once for 6,000 microdollars. The example uses **$0.018** of simulated compute credit across the three dates, even though the maximum holds add up to $0.108. A separate failed day uses another $0.006 and has no CSV.

Call [`dailyCredit`](../saas-starter/daily-inventory.mjs) on the server after authorizing both the owner and access to usage for the selected dates. It reads Postgres without contacting the provider. Keep the amounts out of the customer download.

```js
const usage = await dailyCredit(sql, who, "2024-03-09", "2024-03-11");
if (!usage) throw new Error("Usage unavailable");
const { days, knownCostMicroUsd, totalCostMicroUsd } = usage;
```

- `days` includes every requested date. Only a validated final run read supplies `costMicroUsd`. A confirmed zero differs from `null`, which means unknown. A failed, cancelled or timed-out run can consume credit.
- `knownCostMicroUsd` sums the known amounts, or stays `null` when none are known. `totalCostMicroUsd` stays `null` until every date has an amount. Both sums stay `null` if the dates cross workspaces, projects or environments.
- Both figures cover only the runs saved for this membership. Other owners, manual replays and deleted rows can leave charges outside this view. Reconcile with workspace usage before reporting team spend. A settled run alone says nothing about payment or receipt of the file.

## What happens after an interruption?

| Observation | Action |
| --- | --- |
| `missing` | Check the original approval and owner. A missing row for this owner says nothing about another owner’s run. Never fill an old date with today’s value. |
| `busy` or a lost response | A 90-second database lease limits overlapping calls. After expiry, retry that date with the stored key. A stale caller cannot save over a new lease. |
| `waiting` | The receipt is stored. Check that run again without submitting a replacement. |
| `expired` | This example stops submitting unbound approvals after seven days. Inspect Runs before deciding what to do. The service's content retention is separate. |
| `failed`, `timed_out` or `cancelled` | The date stays unresolved. Investigate the run. The helper never creates a replacement automatically. |
| Complete days but no CSV | Split the requested range where the model or project changed. Each request covers 1 to 31 dates. |

Keep the approval rows while reconciling. Removing a membership deletes its private rows. A job already in flight can finish after access is revoked. Recheck access when serving the file and keep responses private. Deduplication covers the saved request and result. Email, webhooks and other downstream effects need [their own delivery record](completion-webhooks.md).
