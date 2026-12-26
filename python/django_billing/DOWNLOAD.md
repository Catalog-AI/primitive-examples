# Check a Django admin CSV before adding a worker

Run the example with two synthetic customers. A reviewer selects two
approved payments. The worker finishes those matches and leaves the
other customer's job waiting.

Use a POSIX shell and Python 3.13 or 3.14 with SQLite. In a fresh virtual environment,
start at the top of the extracted `django-billing-csv` folder. Skip
the first line if you already have these packages.

```sh
python -m pip install --only-binary=:all: Django==6.1.4 django-import-export==4.4.8 &&
cd ./python &&
python -B -m django_billing.demo_csv --csv
```

Look for `2,2` and `3,`. Review 2 needs both invoices to reach 120 cents
(50 + 70). Review 3 has only 80 + 10, so its count is blank. The worker
runs in the same process. Only the CSV goes to stdout. The explanation
goes to stderr.

Omit `--csv` for four tests and `OK`. Both modes work offline after setup.
They leave no CSV or database behind.

For your own development project, open `python/django_billing/CSV.md`.
Use `first_worker/` and `django_invoice/` from this download. Skip the
older request ZIP and leave `TASKS` alone. Use the command in **Run and
recover** to finish just your selection. The general queue command can
pick another customer's job.

The Primitive Systems example includes its MIT license in each package.
[Django](https://www.djangoproject.com/),
[django-import-export](https://django-import-export.readthedocs.io/)
and their dependencies are installed separately under their own licenses.

## Rebuild the download

From the repository root at the same revision, choose a new output
path. The builder prints the ZIP's SHA-256 and refuses to overwrite files.

```sh
python -IBS python/django_invoice/bundle.py --billing-csv ../django-billing-csv.zip
```
