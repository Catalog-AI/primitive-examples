# Import a CSV into SQLite after the caller exits

A saved upload, a validated file and a committed import are three different things. This example lets you stop between them. The [worker function](invoices.mjs) can run more than once. The [app](app.mjs) commits the invoices and their batch receipt together in its own database.

Keep small imports inline when that works. Use this pattern when validation and writes need to finish after an upload request ends. The three synthetic rows here make the result easy to check.

## Save a batch

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x in a private checkout. From the repository root, run the local tests and generate a worker in a new `first-job/` directory. No installation, account or server is needed.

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

## Which invoices could one payment cover?

A payment of 1,250 cents exactly matches INV-101. Could it also cover a different set of invoices? Check the synthetic export without changing any billing records.

Keep small checks inline. For a larger file the work grows with both the row count and the amount. At this demo’s limits of 2,000 rows and 250,000 cents, the search can check half a billion subtotals.

In `examples/csv-import-worker`, use the synthetic CSV on one private persistent disk, macOS or Linux and Node 24.24+ on 24.x or 26.15.1+ on 26.x. Review [the calculation](payment.mjs) and [its parser](invoices.mjs). Use this checkout’s generator once to create a separate queue. Stop if setup fails. If you already saved the request, skip to the confirmation step. Keep both modules unchanged. The worker checks the entry file but does not pin its imports.

```sh
node ../first-worker.mjs --init --from './payment.mjs#matchPayment' --name match &&
node payment.mjs 1250 < invoices.csv | node first-job-match/worker.mjs request payment-1
```

Close the terminal. Even if the reply was lost, keep that ID, folder, code, amount and exact file. From the same directory in a new terminal, check the save without submitting again.

```sh
node payment.mjs 1250 < invoices.csv | node first-job-match/worker.mjs confirm payment-1
```

Stop on error or `conflict`, even if the exit code is zero. For `succeeded`, run only the last line. A running job also shows `pending`. Check that no pickup is active before approving one attempt with a 20-minute limit. If it times out, confirm again.

```sh
node payment.mjs 1250 < invoices.csv | node first-job-match/worker.mjs work-checked payment-1 --timeout-ms 1200000 &&
node payment.mjs 1250 < invoices.csv | node first-job-match/worker.mjs result-checked payment-1
```

Expect `{"match":"ambiguous"}`. INV-102 and INV-103 also add up to 1,250. A unique combination gives candidate IDs for review. The calculation ignores zero balances and assumes whole invoices in one currency. It cannot tell you which invoices the sender intended.

Run `node --test payment.test.mjs` to check all three outcomes. For example, 2,150 cents matches only INV-101 with INV-102. Nothing matches 1,800 cents.
