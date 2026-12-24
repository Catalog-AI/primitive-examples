# Why does my Django view still wait after `enqueue()`?

Django's default `ImmediateBackend` runs the task before `enqueue()` returns.
`transaction.on_commit()` lets you wait for a successful commit. With the
same backend, your view still waits for the calculation to finish.

## See the order in a request

Use CPython 3.12–3.14 with SQLite and Django 6.1.4. Start in the folder
containing both `django_invoice/` and `first_worker/`.

- With `django-invoice-request.zip`, [verify and extract it](README.md#transfer-the-zip)
  using its own release checksum. Stay in the extracted folder after the
  check. The smaller `django-invoice.zip` omits this test and the command below.
- In a checkout, run `cd python` from the repository root.

```sh
python -B -m django_invoice.request_order
```

[The test](request_order.py) uses the Django test client and temporary data.
It sends POSTs inside the process and opens no listening port.

| POST | What happens before the response? |
| --- | --- |
| `/direct/` | The task runs inside the transaction. |
| `/after-commit/` | Django commits. The task still runs before the view returns. |
| `/rollback/` | Django rolls back the row and discards the callback. No receipt exists. |
| `/queued/` | The callback saves the invoice request. A separate worker does the calculation later. |

The test discards the last reply. A new process reads `march-close READY`.
After the worker exits, another reads `march-close SUCCESSFUL` and
`{"minimumInvoices": 2}`. Look for `OK`.

## Use this in your app

Keep quick work inline. If you have a worker, check which backend the task
uses. For a first queue on one private disk, [try the named invoice backend](README.md#connect-an-existing-development-project)
alongside your existing tasks. The sample only accepts one synthetic batch.
Its views belong in the test suite.

The web database and queue commit separately. A crash between the commits
can leave a row with no receipt. Read the original receipt before trying
again. `READY` means the result hasn't been saved yet. It doesn't tell you
whether a worker has started.

## Record the result in your own app

Suppose your billing screen needs the answer after the worker exits.
Keep the [approved invoice review](admin_report.md) immutable. Store the
count in a separate row so replaying the collection step is safe.

Use a private development copy with the same synthetic batch and dedicated
queue. This example assumes an installed `billing` app with the
`InvoiceReview` model described in the admin guide. If you need a result
model, add this to `billing/models.py`.

```python
class InvoiceMatch(models.Model):
    review = models.OneToOneField(InvoiceReview, on_delete=models.PROTECT)
    minimum_invoices = models.PositiveSmallIntegerField()
```

For a new model, run `python manage.py makemigrations billing`. Review
the migration before applying it with `python manage.py migrate` on
disposable data. Keep the one-to-one constraint in the database.

Copy [record_match.py](record_match.py) from `django_invoice/` to
`billing/management/commands/record_match.py` if that name is free.
Add missing package `__init__.py` files. Use one trusted local operator.
The designated reviewer needs view permission on reviews and add permission
on matches. The command checks both, even on replay.

1. Follow the admin guide to queue the request and confirm `READY`.
   Turn off `APPROVE_DEMO` and reload the app. Keep the same queue path.
2. Run the separate worker once. After it exits, run
   `python manage.py record_match`. Expect `march-close recorded (2 invoices)`.
3. Lost the command's reply? Repeat `python manage.py record_match`.
   Expect `march-close already recorded (2 invoices)` if the write committed.
   Your app can read `review.invoicematch.minimum_invoices` from a fresh
   review instance without accessing the queue.

Collection never enqueues or runs work. A missing or pending receipt, a
changed approval or a conflicting saved count stops the command. Inspect
the original review and queue before continuing.

## Share the request example

From the repository root, build the optional archive in a fresh folder.

```sh
trial=$(mktemp -d "$HOME/django-request.XXXXXX") &&
  python -IBS python/django_invoice/bundle.py --with-request "$trial/django-invoice-request.zip"
```

Share the printed SHA-256 separately. Building the ZIP requires a
checkout. The result collection step requires your development billing app.
