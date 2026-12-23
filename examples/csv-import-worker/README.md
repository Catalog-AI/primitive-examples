# Import a CSV into SQLite after the caller exits

A saved upload, a validated file and a committed import are three different things. This example lets you stop between them. The [worker function](invoices.mjs) can run more than once. The [app](app.mjs) commits the invoices and their batch receipt together in its own database.

Keep small imports inline when that works. Use this pattern when validation and writes need to finish after an upload request ends. The three synthetic rows here make the result easy to check.

## Save a batch

Use Node 24.20+ on 24.x in a private checkout. From the repository root, run the local tests and generate a worker in a new `first-job/` directory. No installation, account or server is needed.

```sh
cd examples/csv-import-worker &&
node --test import.test.mjs &&
node ../first-worker.mjs --init --from './invoices.mjs#parseInvoices' &&
node app.mjs request apr < invoices.csv
```

Expect `{"id":"apr","status":"pending"}`. Close the terminal. The generated client saved the input in `first-job/requests.sqlite`. Keep this queue and the original batch ID. If saving fails, stop. Retry only with that ID and the original bytes, including line endings. A status lookup alone cannot confirm which file was saved.

## Finish in a separate process

Open another terminal in `examples/csv-import-worker`. Review the parser and `first-job/job.json` before running the worker with your permissions.

```sh
node app.mjs status apr &&
node first-job/worker.mjs work-next --id apr &&
node app.mjs status apr &&
node app.mjs apply apr
```

The worker's `succeeded` means validation finished. The app reports `validated` for a good file. Only `apply` writes to `billing.sqlite`. Expect `{"id":"apr","status":"imported","rows":3}` for the three invoices totaling 2,500 cents.

If the final reply goes missing, run `node app.mjs status apr`. If still validated, repeat `node app.mjs apply apr`. The same batch and result return the original receipt. If another batch already owns an invoice, SQLite rolls back the entire new batch, including its receipt. Investigate the conflict before retrying.

A bad row gives `rejected`, a line number and an error code. No rows are applied. Correct the file and use a fresh batch ID. The [test](import.test.mjs) also exits immediately after the commit and checks the actual invoice table after replay.

For larger files or quoted fields, the [optional streaming importer](stream/README.md) resumes at a saved record boundary. It commits one batch at a time.

## Use it in an app

Call `requestImport(id, buffer)` after authorizing a bounded upload. Return 202 for pending work. Use `readImport(id)` on status reads and run the worker and `applyImport(id)` outside the request. Arrange pickup and retry yourself. A worker loop by itself only validates.

This local example has one trusted operator. A shared app needs owner checks on every operation and tenant-scoped batch and invoice keys. Keep both databases private on persistent disk. The receipt records the import, not subsequent edits to invoices.

The [sample](invoices.csv) uses UTF-8, LF or CRLF, the exact header and 1–2,000 unquoted records. IDs have 1–32 uppercase letters, digits, underscores or hyphens and start with a letter or digit. Cents have up to nine digits with no leading zeros except zero. Limit input to 128 KiB and encoded JSON to 256 KiB. For quoted fields use a CSV parser. Larger files need staging and bounded batches.
