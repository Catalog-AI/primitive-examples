# Reconcile an Excel workbook after the caller exits

A warehouse sends `week.xlsx` every Friday. One purchase order can arrive in several
deliveries. Find short, excess and missing deliveries before paying for the order,
even if the next export replaces the file.

Keep the check inline when it fits. Use a worker when the caller needs to leave
before parsing finishes. This example runs on one machine with persistent local
disk. Use only trusted, non-sensitive workbooks in a private directory. The size
limit on the compressed file doesn't protect an upload service from large expansions.

## Save the workbook

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x and npm 11. From a fresh checkout
of the examples on macOS or Linux, review [the function](reconcile.mjs) and [the test](test.mjs).
The setup checks for existing files before installing first-worker 0.9.0.
Keep earlier queues with their original workers. The test uses a temporary queue.
For this example, follow `submit.mjs` below in place of the generator’s generic
`sample.json` command.

```sh
cd examples/workbook-receipts &&
(
  for item in first-job week.xlsx bad.xlsx node_modules; do
    if [ -e "$item" ] || [ -L "$item" ]; then
      echo "Found $item. Start in a fresh checkout." >&2
      exit 1
    fi
  done
) &&
npm ci --ignore-scripts --include=dev &&
node --test test.mjs &&
npm exec --offline --ignore-scripts --no -- primitive-first-worker --init --from './reconcile.mjs#reconcile' &&
node sample.mjs &&
node submit.mjs week-47 < week.xlsx &&
node first-job/worker.mjs summary
```

Expect a pending receipt for `week-47` and `{"pending":1,"completed":0}`.
You can close this terminal. The summary counts saved jobs in this queue.
It cannot tell you whether a worker is running or which batch was saved.
If the command fails, the counts are unknown.

The [submitter](submit.mjs) saved the workbook bytes in `first-job/requests.sqlite`.
Keep the queue, code and installed dependencies together. If the reply is lost,
repeat only `node submit.mjs week-47 < week.xlsx` with the original bytes.
Even saving an unchanged workbook again in Excel can produce different bytes.

## Check the deliveries

Reopen `examples/workbook-receipts`. Review `first-job/job.json` before running
the worker with your permissions.

```sh
node first-job/worker.mjs work-next --id week-47 &&
node first-job/worker.mjs summary &&
node first-job/worker.mjs result week-47
```

Expect `{"pending":0,"completed":1}` before the report.
The worker checks 1,504 order lines against 3,004 receipt lines. Of those
order lines, 1,501 match and three need review. For example, two deliveries of 40 and 60
fill the order for 100 units of `00012` on PO-412. The report counts every
discrepancy and shows the first 20 as they appear on Orders. Here are all three.

| Order | SKU | Ordered | Received |
| --- | --- | ---: | ---: |
| PO-412 | 00014 | 30 | 26 |
| PO-419 | 00012 | 18 | 20 |
| PO-419 | 00023 | 6 | 0 |

## Catch a quantity stored as text

```sh
node submit.mjs week-48 < bad.xlsx &&
node first-job/worker.mjs work-next --id week-48 &&
node first-job/worker.mjs summary &&
node first-job/worker.mjs result week-48
```

The count is now `{"pending":0,"completed":2}`. A `succeeded` receipt means
the check ran. Read the result before using it.
This time `ok` is false. On the Receipts sheet, row 4, enter 26 as a number.
Save a correction under a fresh batch ID. The worker never updates inventory.

For your next batch, follow [the sample](sample.mjs). Use exactly the two tabs
and headers shown, values only, no merges and up to 4,000 data rows per tab.
Keep order IDs, SKUs and unique receipt line IDs as text with 1–32 uppercase
letters, digits or hyphens. Use one line per order and SKU on Orders, at least
one order, and whole quantities from 1 to 1,000,000. Keep the file within
180 KiB so its base64 JSON fits the 256 KiB request limit.

[read-excel-file](https://www.npmjs.com/package/read-excel-file/v/9.3.32) reads the
workbook. Only the fixtures use [write-excel-file](https://www.npmjs.com/package/write-excel-file/v/4.1.23).
