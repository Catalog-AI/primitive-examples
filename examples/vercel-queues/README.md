# Check a saved CSV after the request ends with Vercel Queues

Use this when your app already has Vercel Queues and an approved
[CSV export](../first-export/jobs/csv-export.ts) running on Primitive.
The callback checks that run once per delivery. It saves a private summary
of the verified file, never submits another run and never sends CSV bytes to
the queue. If the caller can check later, use the [reader](../first-export/check-result.mjs)
directly and skip the queue.

## Try the handoff offline

From a checkout with Node 24.20+ on 24.x and npm 11, install the two SDKs
in this example, then run the test.

```sh
cd examples/vercel-queues
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

Only the install needs network access. The [test](consumer.test.mjs) passes
a synthetic delivery through the real callback. Both SDKs receive in-memory
HTTP responses. No Vercel project, credentials or hosted job is needed.

- A pending run requests a 30-second delay. The next delivery verifies the
  selected file against 100,000 synthetic rows for November 2026.
- The app saves the summary, then the acknowledgement fails. Redelivery
  acknowledges without another download or write. A competing update
  using the old approval changes zero rows.
- A different version, a truncated file and an owner change during download
  all leave the summary empty.

## Connect an existing app

Use a Node server. Keep [consumer.mjs](consumer.mjs) in its folder relative to
`../first-export/check-result.mjs` and `../first-export/worker.mjs`. Supply
a Vercel `QueueClient`, a server-side Primitive `Jobs` client with only
`read` access to the approved development project, and a shared app store.
The test's in-memory SQLite database is disposable. Keep the consumer on
the server and separate from any user-facing route.

1. Commit the approval with a fresh opaque ticket (such as a UUID), owner,
   month, workspace, project, reviewed version and saved run ID.
   Call `await scheduleCheck(queue, ticket)` after commit. Recover a lost
   publish reply with the same ticket. Use an outbox if a crash could
   leave the publish unsent.
2. In `app/api/queues/results/route.js` use
   `export const POST = resultCallback({ queue, jobs, store });`.
   Register its matching [queue trigger](https://vercel.com/docs/queues/sdk)
   in `vercel.json`.

```json
{
  "functions": {
    "app/api/queues/results/route.js": {
      "experimentalTriggers": [{ "type": "queue/v2beta", "topic": "csv-results" }]
    }
  }
}
```

Implement `store.open(ticket)` as an authoritative lookup of an approved,
unfinished report for the current owner. Return null for a missing, stale
or completed ticket. Throw on storage errors. In
`store.finishIfCurrent(row, summary)`, recheck the approval, owner and
empty summary in one conditional write. See the SQL in the test.
Check ownership again before showing a summary to a user.

Delivery is at least once. Two consumers can both read the file. Only the
conditional write makes one summary visible. The consumer asks for a retry
after 30 seconds for pending runs and five minutes for errors, including
verification failures. Messages expire one hour after publishing.
Monitor unfinished tickets and reconcile the original run before its data
expires. A callback HTTP 200 can mean a retry was scheduled. The summary
contains the row count, byte count and digest, so it cannot restore expired
CSV bytes. Live queues and functions can incur charges.
