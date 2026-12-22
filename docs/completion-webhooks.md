# What if a webhook arrives before my app saves the run ID?

Save the verified event by run ID, then join it to the receipt your server saves for the signed-in owner. If the response to your original submission was lost, repeat the same request with the same idempotency key. As soon as the app recovers the run ID, the existing completion appears in the owner’s report history.

The [Next.js receiver](../saas-starter/app/api/completions/route.ts) and [PostgreSQL table](../saas-starter/completions.sql) handle both arrival orders. A [history request](../saas-starter/app/api/forecasts/route.ts) needs a single database query after authentication and no requests to the job service. If you rarely check a report, the starter works with polling alone. You can leave this endpoint out.

## Try the race locally

Use Node 24.20+ on 24.x, npm 11 or 12, and PostgreSQL 17 tools on your path. Start at the root of this repository as a non-root user on macOS or Linux.

```sh
cd saas-starter &&
test -f ./proof-completions.mjs &&
test -f ./package-lock.json &&
test "$(npm prefix)" = "$(pwd -P)" &&
npm ci --ignore-scripts --no-fund --no-audit &&
npm test
```

The [proof](../saas-starter/verify.mjs) builds Next.js against pinned starter files. It uses a disposable PostgreSQL cluster on a private socket, two accounts and the [starter’s npm SDK alias](../saas-starter/README.md#run-the-proof-locally). The [relay simulator](../saas-starter/proof-completions.mjs) signs synthetic events using a fresh random secret and sends them to loopback. No service key, public tunnel, email or paid job is needed. This checks the app side. It does not test public DNS or hosted delivery.

| Step | Expected outcome |
| --- | --- |
| Lose the initial submission reply and receive the event first | History shows an unconfirmed request. The webhook cannot associate a user with a run. |
| Restart the app and resume that request | Two submission attempts recover one run. The stored success appears after the app binds the original receipt. |
| Save the receipt first and deliver the event later | The same join works for the 100,000-row CSV. |
| Deliver six copies concurrently, then sign another copy with a new timestamp | Each returns 204. One completion remains for that run. |
| Change the run, event ID, terminal state or event time on a conflicting delivery | The endpoint returns 409 and preserves the original receipt. |
| Deliver an unrecognized run, or sign in as another team member | No extra report appears. |
| Ask for the file | The server independently rechecks the saved run, success, membership, file size and SHA-256. A signed event cannot release a file. |

## Why does the database need two unique keys?

`event_id` identifies a redelivery. `run_id` identifies the one terminal transition this example expects. Neither is an access token. Use one project and environment for this inbox and a separate signing secret for each endpoint. A new job run has a new run ID.

The receiver reads at most 4,096 bytes into its buffer and passes the original bytes and headers to the SDK’s `verifyWebhook`. Parsing and re-serializing JSON first would change signed bytes. Only the verified IDs, outcome, event time and receipt time go into the table. The response is empty.

A transaction attempts `INSERT … ON CONFLICT DO NOTHING`. A conflicting insert can wait for a writer that was invisible at the start of that statement. The receiver compares all four event fields in a **second** statement under [PostgreSQL Read Committed](https://www.postgresql.org/docs/17/transaction-iso.html). It returns 204 only after commit or a matching receipt. An unavailable table returns 503 so the event can be retried.

The saved row supplies the status directly. There is no second write to lose between recording a delivery and updating a report. If you add email or another external action, save a durable outbox entry in the same transaction and make its consumer idempotent. A unique receipt cannot make an external side effect happen exactly once.

## Enable the optional endpoint

1. Start with the [working report and owner checks](../saas-starter/README.md#add-the-feature-to-a-development-checkout). Review and apply [completions.sql](../saas-starter/completions.sql) in the same development database. Use the same project and environment across restarts.
2. Copy [the receiver](../saas-starter/app/api/completions/route.ts), the current [reports route](../saas-starter/app/api/forecasts/route.ts) and [history page](../saas-starter/app/forecasts/page.tsx). Serve `POST /api/completions` without a browser session or redirect. Require HTTPS. Limit request sizes and rates at ingress. Keep the signature check in the handler.
3. Follow [Primitive’s verification steps](https://primitivesystems.dev/docs/webhooks). Save the one-time signing secret as `PRIMITIVE_SIGNING_SECRET` in the server’s secret store. Keep it out of browser variables, logs and source control. Keep the DNS TXT record published. The signed request clock must be within five minutes.
4. Check delivery history after an authorized development run. The service makes up to six delivery attempts. **Redeliver** the original event after a transient fault. Check a 409 against the saved receipt first. Use **Check status** if the event never arrived. Resubmitting a new job can incur another charge.
5. Set a retention period for orphaned and historical receipt IDs that covers your recovery and redelivery window. Limit database access to your app. For multiple environments, isolate the inboxes or bind both unique keys and the history join to a trusted, server-configured source.

To roll back, disable delivery in Settings, unset the server signing secret and redeploy. The starter returns to on-demand status checks. Retain the table for recovery. The [private download checklist](private-downloads.md) still applies.
