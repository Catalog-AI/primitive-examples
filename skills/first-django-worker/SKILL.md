---
name: first-django-worker
description: Add a first long calculation behind a Django request with Django Tasks. Use when enqueue() still blocks the response, when asking if Django 6 includes a worker or needs Celery, or when a task must wait for commit, survive a restart or recover a lost reply.
---

# Run a first Django task outside the request

Django's `ImmediateBackend` runs tasks inline. Keep quick work there. For longer work, [use the project's existing queue](#use-an-existing-model-or-queue) when available.

Try this example in development on one persistent private disk with one worker. Use synthetic inputs. Ask before any download, edit or code run outside the user's authorization. No migration is needed.

## If the view still waits

Check the task’s backend in `TASKS`. Inside the example’s transaction, `on_commit()` postpones the work until commit. With `ImmediateBackend`, the view still waits for the calculation. With the example queue, the callback saves a request and a separate worker finishes it later.

To see the order, use CPython 3.12–3.14 with SQLite and Django 6.1.4. Start at the root of an examples checkout that includes [request_order.py](https://github.com/primitivesystemsdev/examples/blob/f415f17306d16ba444454a58d2aa19ae55582b37/python/django_invoice/request_order.py).

```sh
(cd python && python -B -m django_invoice.request_order)
```

The test sends four POSTs in process with temporary data. Look for `OK`. The smaller ZIP below omits this command.

Rollback discards the callback. When the test drops the response to a committed request, a fresh process reads `march-close READY`. After the worker exits, another reads `march-close SUCCESSFUL`. In your app, recover the original ID and approved input before considering a retry.

For an existing payment model, start with the [billing example](https://github.com/primitivesystemsdev/examples/blob/f415f17306d16ba444454a58d2aa19ae55582b37/python/django_invoice/request.md#record-the-result-in-your-own-app). Adapt its review relation, result field and permission checks. Keep payment details out of task arguments and logs. The web and queue commits are separate, so a crash between them can leave a row without a receipt.

## Run the smoke test

Use a POSIX shell and a CPython 3.12–3.14 virtual environment with SQLite and Django 6.1.4. Only the download needs curl. Review the [source](https://github.com/primitivesystemsdev/examples/tree/661958511c56ba8c130fb2d0473ac2b590b7c93b/python/django_invoice). Already have the ZIP? Set `zip_file` and skip the download. In a new shell, reactivate the environment and restore the printed paths.

```sh
download=$(mktemp -d "$HOME/django-invoice-zip.XXXXXX") &&
  zip_file="$download/django-invoice.zip" &&
  curl -qfsSL --proto '=https' --proto-redir '=https' --max-filesize 35470 -o "$zip_file" \
    "https://github.com/primitivesystemsdev/examples/releases/download/django-invoice-66195851/django-invoice.zip" &&
  printf '%s\n' "$zip_file"
```

Verify before extracting.

```sh
python -IBS -c 'import hashlib, pathlib, sys
actual = hashlib.sha256(pathlib.Path(sys.argv[1]).read_bytes()).hexdigest()
sys.exit(0 if actual == sys.argv[2] else "SHA-256 mismatch")' \
  "$zip_file" 1f6cda5fedb0b1841739bb0c9b41d381eb9cfca61377e1d1152b5120eacdb838 &&
  review=$(mktemp -d "$HOME/django-invoice-review.XXXXXX") &&
  python -IBS -m zipfile -e "$zip_file" "$review" &&
  printf '%s\n' "$review"
```

Review both extracted packages. Run the offline check.

```sh
cd "$review" && python -B -m django_invoice.check
```

Expect `OK` for rollback, a discarded reply and a separate worker. The check removes its temporary queue. Stop here for a trial or skip to [an existing app](#connect-a-development-project).

## Keep one request

From `$review`, create a queue once. Already submitted? Restore `queue` to the original path and skip to the read command.

```sh
queue_dir=$(mktemp -d "$HOME/django-invoice.XXXXXX") &&
  queue="$queue_dir/jobs.sqlite" &&
  python -EBS -m first_worker.app_jobs init "$queue" &&
  printf '%s\n' "$queue"
```

Review `django_invoice/backend.py` and `first_worker/app_jobs/calculation.py`. Only after the developer approves, submit `march-close` once for local owner 1. It matches a 125-cent payment against invoices of 50 and 75 cents.

```sh
python -B -m django_invoice "$queue" --approve-demo
```

Read from that folder without the approval flag, even after a lost reply.

```sh
python -B -m django_invoice "$queue"
```

For `march-close SUCCESSFUL`, use the saved result. Only for `march-close READY`, run one worker and read again.

```sh
python -EBS -m first_worker.app_jobs work "$queue" &&
  python -B -m django_invoice "$queue"
```

Expect `march-close SUCCESSFUL` and `{"minimumInvoices": 2}`.

## Connect a development project

Use a development copy on the same versions. Restore `review` to the verified folder's absolute path. Stop if either package or the `invoices` alias exists.

```sh
app="/absolute/path/to/development-copy"
test -n "${review:-}" && test -f "$review/django_invoice/backend.py" &&
  test -f "$review/first_worker/app_jobs/jobs.py" &&
  cd "$app" && test -f manage.py &&
  python -B -c 'from importlib.util import find_spec
if any(find_spec(name) for name in ("django_invoice", "first_worker")):
    raise SystemExit("Package name already in use")' &&
  test ! -e django_invoice && test ! -L django_invoice &&
  test ! -e first_worker && test ! -L first_worker &&
  mkdir django_invoice first_worker &&
  cp -R "$review/django_invoice/." django_invoice/ &&
  cp -R "$review/first_worker/." first_worker/
```

Exclude both folders from formatters. Beside `manage.py`, repeat the `init` block for a fresh app queue. After the developer approves this synthetic request, append the following to development settings with the new path.

```python
from django.conf import global_settings
from django.core.exceptions import ImproperlyConfigured

TASKS = dict(globals().get("TASKS", global_settings.TASKS))
if "invoices" in TASKS:
    raise ImproperlyConfigured("The invoices task backend name is already in use.")

TASKS["invoices"] = {
    "BACKEND": "django_invoice.backend.InvoiceBackend",
    "OPTIONS": {
        "DATABASE": "/absolute/path/to/jobs.sqlite",
        "APPROVE_DEMO": True,  # Only for the approved synthetic request.
    },
}
```

Register the callback in trusted code inside the default database transaction. A rollback discards it. Outside a transaction `on_commit()` runs immediately.

```python
from functools import partial
from django.db import transaction
from django_invoice.tasks import match

batch = {"invoices": [50, 75], "payment": 125}
transaction.on_commit(partial(match.enqueue, batch))
```

Reload the development app and run the request once. Set `APPROVE_DEMO` to `False` and reload again so running processes pick up the change. Beside `manage.py`, read and work as above using the app's queue and OS account. Never use `--approve-demo` for recovery.

In Django, recover with `result = match.get_result("march-close")`. Call `result.refresh()` before reading `result.return_value` after success. A crash between the two commits can leave no receipt.

## Use an existing model or queue

For model rows, enqueue the saved primary key with `transaction.on_commit()` on a suitable backend. Load the row and save the result in the task. Make repeats safe. This demo rejects model rows.

## When to stop

Stop once a new process reads `SUCCESSFUL`, or on any failed command, digest mismatch or missing receipt. Never replace the queue or pinned hash to continue. Real inputs and production need a different backend. Report files changed and anything untested.
