# Why does my Django view still wait after `enqueue()`?

Django's default `ImmediateBackend` runs the task before `enqueue()` returns.
`transaction.on_commit()` lets you wait for a successful commit. With the
same backend, your view still waits for the calculation to finish.

## See the order in a request

From an empty folder, use a POSIX shell with curl and uv. This downloads
the [47 KiB request example](https://github.com/primitivesystemsdev/examples/releases/tag/django-request-434a48f0)
and checks its SHA-256 before extraction. uv can fetch CPython 3.14 if
needed. You don't need a Django project or a checkout.

```sh
trial=$(mktemp -d "$PWD/django-request.XXXXXX") &&
  curl -qfsSL --proto '=https' --proto-redir '=https' --max-filesize 47760 -o "$trial/request.zip" \
    https://github.com/primitivesystemsdev/examples/releases/download/django-request-434a48f0/django-invoice-request.zip &&
  uv run --isolated --no-project --python 3.14 python -IBS -c '
import hashlib, pathlib, sys, zipfile
archive = pathlib.Path(sys.argv[1])
if hashlib.sha256(archive.read_bytes()).hexdigest() != sys.argv[2]:
    sys.exit("SHA-256 mismatch")
with zipfile.ZipFile(archive) as bundle:
    bundle.extractall(archive.parent / "app")
' "$trial/request.zip" 7777e5aa8e703160988526d91d01a8550304303e7c35c302432ac63c71e1a7c6 &&
  printf '%s\n' "$trial/app"
```

Continue only if a path printed. Review `django_invoice/` and `first_worker/`
there. In the same shell, run the test with Django in a temporary environment.

```sh
cd "$trial/app" &&
  uv run --isolated --no-project --python 3.14 --with Django==6.1.4 python -EB -m django_invoice.request_order
```

Already have CPython 3.12–3.14 with SQLite and Django 6.1.4?
Use `cd python` in a checkout or [verify and extract the request ZIP](README.md#transfer-the-zip).
From the folder containing both packages, run the command below instead.
The smaller `django-invoice.zip` omits this test.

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
`{"minimumInvoices": 2}`. Look for `OK`. The released ZIP uses a dedicated
queue. The checkout also checks that a second run is idle and two earlier
jobs remain pending.

## Use this in your app

Keep quick work inline. If you have a worker, check which backend the task
uses. For a first queue on one private disk, [try the named invoice backend](README.md#connect-an-existing-development-project)
alongside your existing tasks. The sample only accepts one synthetic batch.
Its views belong in the test suite.

The web database and queue commit separately. A crash between the commits
can leave a row with no receipt. Read the original receipt before trying
again. `READY` means the result hasn't been saved yet. It doesn't tell you
whether a worker has started.

## Finish one invoice request with manage.py

Running the next job in the queue can finish someone else's report first.
For the fixed `march-close` demo, copy [work_invoice.py](work_invoice.py)
to an installed development app, for example
`billing/management/commands/work_invoice.py`. Use a free command name and
add missing package `__init__.py` files. Get `django_invoice` and
`first_worker` together from the same checkout. Older ZIPs without the
command also lack the queue method it needs.

After a [saved admin request](admin_report.md) shows `READY`, turn off
`APPROVE_DEMO`, reload the app and keep the original absolute queue path.
In a separate terminal with the same environment active, run once.

```sh
python manage.py work_invoice
```

Expect `march-close SUCCESSFUL`. The command reads the `invoices` backend
from settings, checks the saved batch and runs only owner 1's approved
request at the reviewed calculation revision. Earlier rows stay pending.
If the terminal closes, check the receipt again. Repeating the command
after success prints `Idle. march-close already succeeded.` If it finds
no saved request, check the original path and whether the web transaction
committed. The command never submits work.

Use one operator. A second process or an interruption before the save
can repeat the calculation. Keep it free of side effects.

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
2. [Finish the saved request](#finish-one-invoice-request-with-managepy) once. After it exits, run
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
