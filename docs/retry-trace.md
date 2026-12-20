# Did a BullMQ or Sidekiq retry write the same export twice?

Read the records at the destination for one owner and one export request. Match them to durable receipts from every attempt. Two distinct committed records prove a duplicate for that request. To confirm a single write, you also need a complete history. If a worker disappeared after writing and nobody recorded the result, keep the outcome open until you reconcile it.

[Sidekiq documents the gap between finishing a job and acknowledging it](https://github.com/sidekiq/sidekiq/wiki/Best-Practices). [BullMQ can accept an ID again after its prior job is removed](https://docs.bullmq.io/guide/jobs/job-ids). Both cases are reasons to store the business operation ID at the destination, independent of the queue. The example below runs on PostgreSQL alone. It does not start Redis or either queue.

## See both outcomes in two files

Use Node 24.20+ on the 24.x line and PostgreSQL 17 with `initdb`, `pg_ctl` and `psql` on PATH. From the repository root, run as an ordinary macOS or Linux user. Each command starts its own database on a private Unix socket and removes it afterwards. No package install, account, production connection or credentials needed.

```sh
traces=$(mktemp -d)
node examples/postgres-retry.mjs --trace stable > "$traces/stable.json"
node examples/postgres-retry.mjs --trace changed > "$traces/changed.json"
printf 'Open the files in %s\n' "$traces"
```

Select **Open JSON** in the [local retry inspector](https://primitivesystems.dev/tools/retry-inspector) and select each file. You can also use its three built-in cases. Input stays in the tab. The saved report contains attempt outcomes and numbered receipts. Keep the original trace for reanalysis.

| File | Attempt one exits 42 after committing | Attempt two exits 0 | Verdict |
| --- | --- | --- | --- |
| `stable.json` | Stores record 1 | Finds the same bytes under the original key and records a suppression | `one_confirmed` |
| `changed.json` | Stores record 1 | Writes record 2 under a new key | `duplicate` |

Both files describe the [same 100,000-row payload](retry-report.md). Every stored CSV is 2,377,880 bytes and has the same hash. That hash confirms identical content. Only the receipts distinguish these two histories. The stable-key fixture also checks that a conflicting submission with different content rolls back without adding a receipt.

## Can I check a saved trial after it expires?

Before expiry, download the CSV from [Try](https://primitivesystems.dev/try). Choose **Export evidence** to save one run or **Export trial** to save all runs. Keep these files private.

Open the JSON in the [local retry inspector](https://primitivesystems.dev/tools/retry-inspector). Select the run, choose a file record and compare your original download. This works after expiry if you already have both files. The inspector cannot recover a lost download. A matching size and SHA-256 establish agreement with the selected record. The JSON itself still needs a trusted source. To detect missing or incorrect rows in a report, [compare it with the approved snapshot](csv-completeness.md).

## Adapt an existing queue

1. Generate a durable request ID when the user requests the export. Include the owner, export parameters and input revision in the identity or bind them to it. Reuse the same ID and payload on retry. A new, intentional export gets a new request ID.
2. Record each execution separately. Preserve a missing exit as `null`. A queue job ID can span multiple executions.
3. Persist an immutable record and its commit receipt in one transaction. Record a suppression only after verifying a prior record matches the same request and content. The [fixture](../examples/postgres-retry.mjs) uses a primary key and [PostgreSQL INSERT … ON CONFLICT DO NOTHING RETURNING](https://www.postgresql.org/docs/17/sql-insert.html). It checks the stored bytes before commit. It embeds fixed test data. Bind parameters in an application.
4. After all attempts have settled, read attempts, receipts and destination records for the same owner and request from a consistent snapshot. Check the original commit for every suppression. Preserve historical record identities even if a newer file replaced an older one. A listing of current files can hide overwrites.

The [adapter](../examples/retry-trace.mjs) takes three arrays. Run this synthetic example from the repository root. Replace its fixture with the results of your own scoped queries in your application.

```sh
node --input-type=module <<'JS'
import { retryTrace } from "./examples/retry-trace.mjs";
const operation = "shop-7/export-23";
const trace = retryTrace({
  operation,
  attempts: [
    { operation, id: "first", exitCode: 42 },
    { operation, id: "retry", exitCode: 0 }
  ],
  records: [{ operation, id: "write-9" }],
  receipts: [
    { operation, id: "tx1", attemptId: "first", type: "committed", recordId: "write-9" },
    { operation, id: "tx2", attemptId: "retry", type: "suppressed", recordId: "write-9" }
  ],
  reconciled: true
});
console.log(JSON.stringify(trace, null, 2));
JS
```

Only set `reconciled` after independently checking coverage. Omit it if jobs are still running, retention expired, a source is unavailable or the history is uncertain. An unexplained second commit for the same record also leaves a gap. The adapter rejects mixed operation IDs and duplicate row IDs. It emits temporary labels in place of source identifiers and drops extra fields. It accepts up to 100 attempts, 512 receipts and 512 records. It never opens a database. Your application must enforce ownership and verify the input and stored content.

A trace covers one effect. If an export also sent an email or wrote to another store, reconcile that system separately. An adapter cannot reconstruct a missing receipt or prove that an unobserved write never happened.

## What exit code should a script check?

With the [signed CLI 0.2.0 installed](https://primitivesystems.dev/docs/install), run the following commands in the same shell as the first example.

```sh
./node_modules/.bin/primitivectl trace inspect "$traces/stable.json" --json
./node_modules/.bin/primitivectl trace inspect "$traces/changed.json" --json
node examples/check-retry-traces.mjs
```

Read `verification.verdict` from the JSON. Check the process exit as well. The [local check](../examples/check-retry-traces.mjs) asserts all three cases.

| Verdict | Exit | Next step |
| --- | ---: | --- |
| `one_confirmed` | 0 | Verify the bytes, owner and any separate deliveries. |
| `duplicate` | 0 | Stop automatic replay. Reconcile the distinct writes before deciding how to compensate. |
| `unknown` | 6 | Preserve the trace and investigate gaps. A missing receipt cannot establish that retrying is safe. |

Treat other failures or missing JSON as a failed check. Commit receipts for two distinct records still establish duplication when coverage is partial. A single observed write in a partial history stays unknown.
