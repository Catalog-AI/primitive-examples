# Resume an invoice import at a CSV record boundary

Use this when a file is too large for [one request](../README.md) or includes quoted fields. Each group of up to 500 invoices commits independently. If the whole file must succeed or fail together, stage the rows and publish them in a separate transaction instead.

## Stop after 500 invoices

Use Node 24.20+ on 24.x, npm 11 and a private checkout. From the repository root, install [csv-parse](https://csv.js.org/parse/) only in this optional directory. The other commands run locally.

```sh
cd examples/csv-import-worker &&
npm install --prefix ./stream --workspaces=false --ignore-scripts --no-save --package-lock=false csv-parse@7.0.3
```

If you completed the [small import](../README.md), reuse its generated worker and databases. The sample here uses different invoice IDs. Otherwise create the same worker once.

```sh
node ../first-worker.mjs --init --from './invoices.mjs#parseInvoices'
```

After setup succeeds, stage the example upload.

```sh
node stream/sample.mjs &&
node stream/import.mjs request demo
```

The sample creates `stream/demo.csv` without overwriting a file. Its 1,001 invoices include multiline notes. The request records the file digest and returns `pending`. Close the terminal.

From the same directory, review `invoices.mjs` and `first-job/job.json` before running the worker with your permissions. Run one batch and let the process exit.

```sh
node stream/import.mjs work demo --once
```

Expect `partial`, 500 rows and offset 85814. In a fresh terminal, check progress and finish the file.

```sh
node stream/import.mjs status demo &&
node stream/import.mjs work demo &&
node stream/import.mjs status demo
```

Expect `imported`, 1,001 rows and offset 171990. Try `node --test stream/import.test.mjs` to see recovery when the invoice transaction commits but the progress update fails.

## What survives a restart

Keep the original file, `stream/progress.sqlite`, `billing.sqlite` and `first-job/` together on private, persistent local disk. The [importer](import.mjs) streams the entire file to verify its SHA-256 on each request and worker start. Parsing resumes at the saved byte offset. A changed file stops the worker. Restore the exact bytes before restarting.

Only the invoice ID and amount go to the local [app](../app.mjs). A batch ID is derived from the file digest and starting offset. After the app confirms the batch, the importer saves the last record’s own [byte count](https://csv.js.org/parse/options/info/) plus the stream’s starting offset. The parser may already have read further.

If progress lags a commit, rerun `work` for the same upload. The same batch recovers its application receipt. On a bad record or invoice conflict, stop and reconcile earlier commits before preparing a corrected file. A changed file produces new batch IDs.

## File contract

One trusted local operator stages an immutable `stream/ID.csv` before calling `request ID`. Use 1–48 lowercase letters, digits, underscores or hyphens for the ID. Run one importer. Keep paths and uploads private.

Use UTF-8 without a BOM, consistent LF or CRLF endings and the header `invoice_id,amount_cents` or `invoice_id,amount_cents,note`. The [invoice rules](../README.md#use-it-in-an-app) still apply to the first two fields. The importer discards notes. Limits are 64 MiB, 100,000 invoices and `max_record_size: 8192` for the parser.
