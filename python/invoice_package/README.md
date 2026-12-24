# Export two saved payment checks as a Frictionless Data Package

A bookkeeper needs the results and the candidate invoice amounts after the
worker exits. Send two related CSVs in one folder. The recipient can validate
the files after moving them without access to the worker's SQLite database.

This local example uses Python 3.11+ with SQLite. It needs no account,
server or package install. It uses the [existing worker](../first_worker/app_jobs/)
and a fixed synthetic shop. Tiny inputs make the answers easy to check.
Keep small calculations inline in an app.

## Save and finish the checks

Start in the `python/` directory of this checkout in Bash or Zsh. Use one
private directory and one worker. Stop on any error.

```sh
demo=$(mktemp -d "$HOME/payment-report.XXXXXXXX") &&
  db="$demo/receipts.sqlite" &&
  python3 -EBS -m first_worker.app_jobs init "$db" &&
  echo "$demo"
```

Review [the two payments](./__main__.py). A is 125 cents against 50, 75
and 100. B is 80 cents against two separate 50-cent invoices. To approve
both for local calculation, run this once.

```sh
python3 -EBS -m invoice_package approve-demo "$db"
```

Each command exits. In another shell, set `demo` to the printed directory
and `db="$demo/receipts.sqlite"`. If you lose a reply, use
`python3 -EBS -m invoice_package check "$db"` to read the receipts.
The approvals commit separately. If interrupted between them, confirm the
original files, database and both approvals before repeating `approve-demo`.
Identical requests reuse their receipts. If a revision changed, finish
with the original reviewed files instead.

```sh
python3 -EBS -m first_worker.app_jobs work "$db" &&
  python3 -EBS -m invoice_package check "$db"
```

Expect `A succeeded` and `B pending`. An export now would stop before
creating the report. Finish B, then export without rerunning either match.

```sh
python3 -EBS -m first_worker.app_jobs work "$db" &&
  python3 -EBS -m invoice_package export "$db" "$demo/report" &&
  cat "$demo/report/payments.csv"
```

```csv
payment_ref,payment_cents,minimum_invoices
A,125,2
B,80,
```

The empty field means **no exact match**. A pending job never produces
a blank answer. The two rows for B in `candidates.csv` have distinct
positions, so equal invoice amounts stay separate.

## Move and validate the report

Move the complete `report/` folder. Keep the database private. The
[Data Package](https://framework.frictionlessdata.io/docs/framework/package.html)
descriptor uses paths relative to itself. It records file sizes, SHA-256
hashes, column types, primary keys and a foreign key joining each candidate
to its payment. If you have the [Frictionless CLI](https://framework.frictionlessdata.io/docs/guides/validating-data.html),
check the copy from a different directory. This example was tested with
Frictionless 5.21.0.

```sh
mv "$demo/report" "$demo/monthly-close" &&
  frictionless validate "$demo/monthly-close/datapackage.json" --type package
```

Validation checks file structure and relationships between rows. It
cannot prove a payment matched the right invoices. Check A independently
(50 + 75 = 125, no single invoice is 125). For B the possible sums
are 0, 50 and 100.

The descriptor is written last. A repeated export to an identical folder
checks the bytes and leaves them alone. For a partial or changed folder,
keep it for inspection and export to a fresh one. To check the example
without the optional CLI, run `python3 -EBS -m unittest invoice_package.test_report`.

For real data, authorize access to **both tables** and each receipt, bind
the reviewed inputs and calculation revision to the owner, and use a
dedicated queue. A checksum can detect a changed CSV only if you trust
the descriptor. The example does not choose which invoices to settle.
