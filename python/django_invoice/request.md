# Why does my Django view still wait after `enqueue()`?

Django's default `ImmediateBackend` runs the task before `enqueue()` returns.
`transaction.on_commit()` lets you wait for a successful commit. With the
same backend, your view still waits for the calculation to finish.

## See the order in a request

In a checkout, use CPython 3.12–3.14 with SQLite and Django 6.1.4.
From the repository root, run

```sh
cd python && python -B -m django_invoice.request_order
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
