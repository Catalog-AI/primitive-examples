# Let a customer close the tab and download a private CSV after a deploy

Give the customer an application request ID. Keep the provider run ID and credentials on the server. A customer should be able to sign back in, find the report in their history and collect the file without relying on the original tab.

[Try this in the Next.js SaaS Starter](../saas-starter/README.md) with Postgres and signed sessions. For a standalone SQLite demonstration use the [App Router example](../nextjs/README.md).

For paginated reports, [check the CSV against a trusted source](csv-completeness.md) before marking it ready. A duplicate row can replace a missing record while keeping both the row count and byte count unchanged.

## Which state survives the deploy?

| Record | Store it in | Why it matters |
| --- | --- | --- |
| Request ID, authenticated owner, active team membership and exact inputs | Application database, before submitting | The report can be found after a lost connection. The browser cannot choose the owner. |
| Used request ID, account and creation time | [Separate reservation](../saas-starter/reserve-requests.sql) | Leaving a team deletes the report. A stale retry after rejoining must not create a new billable job. |
| Unique submission key | Same row, generated on the server | Retry in the same project and environment with the identical input and key. Changing the key can start a second billable run. |
| Provider run ID | Same row after the service accepts the request | A 202 confirms submission. Retrieve status until the run succeeds or reaches another terminal state. |
| Completion event ID | [Separate inbox keyed by event and run](completion-webhooks.md) | A verified, deduplicated event supplies a status for the owner’s history. Always authorize the download separately. |
| File ID, length, digest, expiry and bytes | Provider’s private artifact store during its retention window | Match the file to the successful run, verify its bytes, then authorize the response again. |

See the [table and uniqueness constraints](../saas-starter/schema.sql) and [working route](../saas-starter/app/api/forecasts/route.ts). If a user needs access beyond the project’s one, three or seven days, copy the verified file to private storage under your retention policy before it expires. A saved run ID alone cannot extend its lifetime.

## Who can read a 2 MB report?

A server can fetch a file on behalf of a customer. It still has to decide which customer may receive it.

- **Trigger.dev** can return a CSV string as task output. Its [limits](https://trigger.dev/docs/limits) allow up to 10 MB of output. Above 512 KB, Trigger.dev offloads it to object storage and [run retrieval](https://trigger.dev/docs/runs) can supply a presigned URL. For an existing Trigger.dev app, check the encoded size and retention first. To support revocation during transfer, fetch the result on the server and recheck access before responding. A shared presigned URL can outlive a membership.
- **Primitive Systems** can store the CSV as a private artifact alongside a bounded TypeScript job. The app keeps the request and run IDs in Postgres. It verifies the artifact against the successful run and sends the file under the current user’s session. [Try the 2,266,683-byte case locally](../saas-starter/README.md#verify-the-100000-row-csv). Choose a networked worker if the computation itself needs a live database or API.
- **Existing private storage** works with a worker you already run. Store a versioned object reference with the owner, expected size, digest and expiry. If the app promises immediate revocation, test the download path after removing access.

## Which ID should a retried job return?

Return the current attempt’s `file.id` in `artifactId`. The receipt records the write for the logical run. A retry can reuse that receipt while creating a new file.

```ts
const file = await ctx.artifacts.put("report.csv", csv, "text/csv");
const receipt = await ctx.artifacts.commit(file.id);
return { artifactId: file.id, receipt: receipt.id };
```

In the [report job](../jobs/report.ts), returning `receipt.id` or the failed attempt’s file ID can pass the build check and still fail at runtime. A committed write alone cannot establish that a file is available. Check the original run and [its write history](retry-report.md) before deciding whether to start another run.

[Run the local check](../README.md#run-the-report-locally) before deploying. It exercises the same code that ships with the Next.js example. Attempt one commits and exits with code 42. Attempt two must stage the same filename, type and bytes, receive the existing receipt, and return the second file ID. The test uses an in-memory store. Verify the promoted artifact and the caller’s access separately on the successful hosted run.

## Which field contains the SHA-256?

For Primitive Systems, use `file.digest` from the successful run’s `artifacts` array. The [OpenAPI Artifact schema](https://primitivesystems.dev/openapi.json#/components/schemas/Artifact) requires `id`, `name`, `size`, `digest`, `contentType` and `expiresAt`. The [test fixture](../saas-starter/fixture.mjs) builds the metadata from actual report bytes. A mock that uses `sha256` in place of `digest` can hide a broken download.

For example, the [one-row report](../saas-starter/README.md#verify-the-100000-row-csv) has the following integrity fields.

```json
{
  "size": 64,
  "digest": "1141a7182acad08bed39b618d16870c765cfc764646566bd74faa973498106d2"
}
```

Give the complete record to `jobs.artifacts.downloadVerified(file)`. The SDK compares the length and SHA-256 with those fields. When using HTTP directly in Node, compare `bytes.byteLength` with `file.size` and `hash("sha256", bytes, "hex")` from `node:crypto` with `file.digest`. Use the raw bytes before decoding or changing line endings. Reject any mismatch and recheck membership before returning the file.

## Can a file with a matching digest still be wrong?

Yes. A report for 301 units can be saved and hashed correctly even if the user asked for 300. A file with 100,000 rows can also repeat trial 99,998 and skip 99,999. In the [Next.js example](../saas-starter/README.md#can-the-wrong-report-have-a-valid-digest), both files pass the transfer check. The server then rejects them with HTTP 503 before returning any CSV bytes.

Compare the file with the inputs you saved before submission. For the example’s fixed numeric format, [the validator](../saas-starter/app/api/forecasts/validate.ts) checks the exact columns, row sequence and inventory arithmetic. A consistent report could still use the wrong data. For an export of database rows, [check against an independent read of the same snapshot](csv-completeness.md#verify-two-postgresql-sessions).

## What to test

1. Interrupt the provider response after acceptance. Query the owner’s saved requests, resume the unconfirmed entry and check the job received exactly the same input and key. Count logical runs separately from HTTP requests.
2. Restart the app. Visit the history with a new session for the owner. Verify that a second account, even on the same team, can neither check status nor download the result.
3. Check the file name, type, size limit, expected artifact ID and expiry. Reject a same-length file with changed bytes. Always use a fixed download name and private, non-cacheable responses.
4. Revoke membership while the server is waiting for bytes. Check access and expiry again just before sending the bytes. The [local proof](../saas-starter/verify.mjs) expects 404 and no CSV.
5. Check the ledger if a job retries after a write. Identical file hashes alone cannot tell you whether two writes occurred. [Reproduce the difference](retry-report.md).

The sample buffers one numeric CSV. The app caps the summary at 1 KiB and the 100,000-row version at 3 MiB. For larger files, verify a bounded staging copy before releasing it or use a storage system with integrity and authorization controls appropriate to the file size. Keep provider keys and permanent storage URLs out of browser responses.
