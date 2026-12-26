# Match two customers' invoices after the request ends

Two customers each have a December review. One paid the amount of a single
invoice. The other's payment covers two. Can your billing page show each
customer their own answer after the web process stops?

The [Django Tasks demo](../django_invoice/README.md) deliberately accepts
only one fixed request. For an existing billing app, [matches.py](matches.py)
uses its underlying SQLite worker directly. It leaves `TASKS` alone.
The staff member approves a calculation on a saved review. The helper
reads amounts and ownership from that row. It never moves money.

Need a CSV from Django admin? [Finish just the selected matches and
export their counts with django-import-export](CSV.md).

## Try it in a development copy

Use Django 6.1.4, CPython 3.12–3.14, the default database and standard
Django permissions. Use only synthetic data. The installed app is
`billing` and has an `InvoiceReview` model with these fields.

- `owner` points to an active customer. `approved_by` points to the staff
  member who approved this calculation.
- `reference` is an opaque slug of 1–64 ASCII letters, digits, underscores
  or hyphens. Keep it unique per owner and never reuse it.
- `batch` is a JSONField such as `{"invoices": [50, 70], "payment": 120}`.
  Use 1–100 invoices and whole cents from 1 to 250,000.

This example uses the actual customer ID as the queue owner. Start with a
new file. The [single-review admin demo](../django_invoice/admin_report.md)
uses a fixed queue owner and expects the reviewer to own the row.

Use positive integer or UUID user IDs. Keep approved rows immutable.
Corrections need a fresh reference. Adapt the permission checks before
using a different policy.

1. [Verify and extract the request ZIP](https://github.com/primitivesystemsdev/examples/releases/tag/django-request-434a48f0).
   Review both packages. [Copy them beside manage.py](../django_invoice/README.md#connect-an-existing-development-project)
   and stop there, before creating a queue or configuring any backend.
2. Copy [matches.py](matches.py) to `billing/matches.py` and
   [check_matches.py](check_matches.py) to `billing/test_matches.py`.
   Stop if those files exist. The test assumes Django's default User and
   the fields above. It gives two owners the same reference. If your app
   uses globally unique references, give the second fixture its own
   reference and keep your existing database constraint.
3. Run `python manage.py test billing.test_matches`. It uses a temporary
   queue and covers rollback, a repeated submission, two separate worker
   processes and a read by the wrong customer.

Expect one invoice for Alice and two for Bob. The test also checks that
Bob cannot read Alice's review. Run it before connecting any views.

## Connect your approval and customer views

Use a fresh queue just for these matches. In development settings set
`INVOICE_MATCH_DATABASE` to an absolute file path in an existing private
directory on persistent local disk outside the app. Initialize it once
beside `manage.py`.

```sh
python manage.py shell --no-imports -c '
from django.conf import settings
from first_worker.app_jobs.jobs import Jobs
Jobs(settings.INVOICE_MATCH_DATABASE).init()'
```

In the existing authenticated, CSRF-protected staff POST, first save the
approved review inside the default database transaction. Call the helper
before leaving that transaction.

```python
from billing.matches import queue_approved

queue_approved(review.pk, request.user)
```

The reviewer needs `billing.change_invoicereview`. The helper reloads
the approval and permission after commit. A rollback cancels submission.
Outside a transaction it runs immediately. The web and queue commits are
separate, so a committed review can have no receipt.

In the signed-in customer's read view, use the review's primary key and
the authenticated user. Never accept an owner from request data.

```python
from billing.matches import saved_match

receipt = saved_match(pk, request.user)
```

Read before retrying a lost reply. `None` means no receipt in this queue.
Check the path and approval before retrying the same unchanged review.
A receipt for different inputs or a different reviewed revision raises
`Conflict`. A missing or unavailable queue raises a SQLite error. Stop
and investigate either one. Keep responses private and uncached.

For `receipt["state"] == "pending"`, run the command below from a trusted
terminal with the same settings and OS account. It takes the oldest pending
job for this calculation, which can belong to another customer. Check the
original receipt again. Run the command one job at a time until it prints
`Idle`. The web app can be offline.

```sh
python manage.py shell --no-imports -c '
from django.conf import settings
from first_worker.app_jobs.jobs import Jobs
print("Saved" if Jobs(settings.INVOICE_MATCH_DATABASE).work_one() else "Idle")'
```

Read again. For `succeeded`, show `receipt["result"]["minimumInvoices"]`.
A result of `None` means no combination totals the payment. The count
doesn't identify which invoices to settle. Use one operator. Interruption
can repeat this pure calculation. Keep the app database and queue together
across restarts and use a new queue if you reset the app database.
