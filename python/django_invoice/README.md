# Run a first Django task after the caller exits

How many invoices could explain a 125-cent payment? Here the only invoices
are 50 and 75 cents. Django saves the request, exits and can fetch the
answer later by ID. A separate Python process runs the calculation.

This example uses the [Django Tasks API](https://docs.djangoproject.com/en/6.1/topics/tasks/)
with one named backend and the [0.0.3 local worker](https://github.com/primitivesystemsdev/examples/releases/tag/python-worker-78f37bb7).
Use one private, persistent local disk and one worker. No broker, FastAPI,
hosted account, network connection or API key is needed after setup.

## Try the handoff

Use CPython 3.12–3.14 with SQLite and Django 6.1.4. From the repository root
in a fresh virtual environment, install Django if needed. Then run the
offline check. It uses temporary data and covers rollback and lost replies.

```sh
python -m pip install Django==6.1.4
cd python
python -B -m django_invoice.check
```

To step through it yourself, stay in `python/`. This creates a new queue
and leaves it in place. Keep the printed path.

```sh
queue_dir=$(mktemp -d "$HOME/django-invoice.XXXXXX") &&
  queue="$queue_dir/jobs.sqlite" &&
  python -EBS -m first_worker.app_jobs init "$queue" &&
  printf '%s\n' "$queue"
```

Review [the calculation](../first_worker/app_jobs/calculation.py) and
[the allowed input](backend.py). Only if you approve this synthetic report
for owner 1, submit `march-close` once.

```sh
python -B -m django_invoice "$queue" --approve-demo
```

If you missed the reply, **leave off the flag**. This checks the saved
request without granting approval or starting work.

```sh
python -B -m django_invoice "$queue"
```

Expect `march-close READY`. If the queue is unavailable or the request is
missing, stop and check the original path. Once confirmed, run one worker
and read the completed result from a new Django process.

```sh
python -EBS -m first_worker.app_jobs work "$queue" &&
  python -B -m django_invoice "$queue"
```

Expect `march-close SUCCESSFUL` and `{"minimumInvoices": 2}`. Only the worker
runs the calculation in this workflow. Repeating the approved request returns its existing
receipt. Keep the reviewed code to finish pending work after a change.

## Connect an existing development project

Put this checkout's `python/` on the Django app's import path. Keep running
the worker from that directory. For your first queue, add the following
setting with its absolute path. If `TASKS` already exists, add just the
`invoices` entry. Only enable the grant for the reviewed synthetic report.

```python
TASKS = {
    "invoices": {
        "BACKEND": "django_invoice.backend.InvoiceBackend",
        "OPTIONS": {"DATABASE": "/absolute/path/to/jobs.sqlite", "APPROVE_DEMO": True},
    },
}
```

From trusted application code, defer submission until the default database
transaction commits. Outside a transaction the callback runs immediately.

```python
from functools import partial
from django.db import transaction
from django_invoice.tasks import match

batch = {"invoices": [50, 75], "payment": 125}
transaction.on_commit(partial(match.enqueue, batch))
```

After commit, use `result = match.get_result("march-close")`. Call
`result.refresh()` to update that object and read `result.return_value`
after success. Setting `APPROVE_DEMO` to false stops new submissions and
leaves accepted work readable. Django and queue commits are separate.
A crash between them can leave no receipt.

## Limits

This single-operator example accepts one fixed ID, owner, ordered batch
and code revision. Keep it private. Never let a request set the approval
flag or choose a function. The worker sees a batch, never a task import path.
It can repeat work after interruption, so keep calculations side-effect free.

The receipt stays `READY` until the result is saved. A worker error
leaves it pending. Check the worker exit and output. Execution signals,
attempt counts, timings, `RUNNING` and `FAILED` aren't recorded. The adapter
uses the same private return field as Django 6.1.4's
[immediate backend](https://github.com/django/django/blob/839abf0081a919cce3b73c11830df1a3482f2443/django/tasks/backends/immediate.py)
so `refresh()` can update a result. Rerun the check before upgrading Django.
