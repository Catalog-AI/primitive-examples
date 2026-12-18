# Let a customer close the tab and download a private CSV after a deploy

Give the customer an application request ID. Keep the provider run ID and credentials on the server. A customer should be able to sign back in, find the report in their history and collect the file without relying on the original tab.

[Try this in the Next.js SaaS Starter](../saas-starter/README.md) with Postgres and signed sessions. For a standalone SQLite demonstration use the [App Router example](../nextjs/README.md).

## Which state survives the deploy?

| Record | Store it in | Why it matters |
| --- | --- | --- |
| Request ID, authenticated owner, active team membership and exact inputs | Application database, before submitting | The report can be found after a lost connection. The browser cannot choose the owner. |
| Unique submission key | Same row, generated on the server | Retry in the same project and environment with the identical input and key. Changing the key can start a second billable run. |
| Provider run ID | Same row after the service accepts the request | A 202 confirms submission. Retrieve status until the run succeeds or reaches another terminal state. |
| File ID, length, digest, expiry and bytes | Provider’s private artifact store during its retention window | Match the file to the successful run, verify its bytes, then authorize the response again. |

See the [table and uniqueness constraints](../saas-starter/schema.sql) and [working route](../saas-starter/app/api/forecasts/route.ts). If a user needs access beyond the project’s one, three or seven days, copy the verified file to private storage under your retention policy before it expires. A saved run ID alone cannot extend its lifetime.

## What to test

1. Interrupt the provider response after acceptance. Query the owner’s saved requests, resume the unconfirmed entry and check the job received exactly the same input and key. Count logical runs separately from HTTP requests.
2. Restart the app. Visit the history with a new session for the owner. Verify that a second account, even on the same team, can neither check status nor download the result.
3. Check the file name, type, size limit, expected artifact ID and expiry. Reject a same-length file with changed bytes. Always use a fixed download name and private, non-cacheable responses.
4. Revoke membership while the server is waiting for bytes. Check access again just before sending them. The [local proof](../saas-starter/verify.mjs) expects 404 and no CSV.
5. Check the ledger if a job retries after a write. Identical file hashes alone cannot tell you whether two writes occurred. [Reproduce the difference](retry-report.md).

The sample buffers one small numeric CSV, capped at 1 KiB in the app. For larger files, verify a bounded staging copy before releasing it or use a storage system with integrity and authorization controls appropriate to the file size. Keep provider keys and permanent storage URLs out of browser responses.
