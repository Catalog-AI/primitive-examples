# Export a staff member's stock forecasts from Django admin

A buyer selects a saved stock count, authorizes a forecast and returns later for the CSV. If a surrounding transaction rolls back, no submission leaves Django. The CSV can combine completed snapshots but must belong to one signed-in user.

Need a spreadsheet? [Export finished forecasts to Excel with django-import-export](EXCEL.md). The worker runs the simulation. The admin action formats up to 120 saved results. [Download the example and checksum](https://github.com/primitivesystemsdev/examples/releases/tag/django-stock-b80dc26a).

Already have a Django admin app? [Add `stock_reports` to it](#use-it-in-a-development-app), then [finish one report with the local worker](#pick-up-one-report-in-a-local-project). You don't need a new project. The `primitive-forecast-init` command creates FastAPI projects only. Copy the [local command](management/commands/local_forecast.py) and the other modules from one reviewed commit. To see the flow first, run the disposable demo below.

## Try the admin actions offline

From the repository root with Python 3.12+ and SQLite, run the following in a fresh environment.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install --only-binary=:all: Django==6.1.4
cd python
../.venv/bin/python -B -m stock_reports.restart_demo
```

The [demo](restart_demo.py) creates a temporary Django project with `startproject`. A synthetic buyer approves a report through Django's admin test client. The process exits with the report still pending. A separate `manage.py` command runs 100,000 trials. The demo discards its reply, checks the saved receipt in a new process and downloads the buyer's CSV through admin. Both SQLite files disappear when the demo exits. After installation this needs no server, account, network or key.

A successful row for item 42 has these columns. The capture time varies.

```csv
item,captured,stock,trials,stockouts,shortfall
42,2026-01-01T00:00:00+00:00,300,100000,49415,1319085
```

Run the [tests](tests.py) for lost replies, permission changes, rollback and selecting the right job when two are waiting.

```sh
../.venv/bin/python -B -m django test stock_reports --settings=stock_reports.test_settings -v 2
```

## Pick up one report in a local project

Use a development copy of your existing Django admin app, or a fresh project if you don't have one. Use synthetic data, `DEBUG=True` and private, persistent local storage. Follow steps 1 and 2 under [development setup](#use-it-in-a-development-app). Keep [first_worker](../first_worker/local.py) on the same import path. In this project's settings, choose the local calculation and skip the hosted setup in step 3.

```python
from first_worker.local import LocalJob

INVENTORY_API = LocalJob(BASE_DIR / "local-jobs.sqlite3")
```

1. Run `python manage.py local_forecast --init` once before approving any reports. Keep the jobs file alongside the Django database. Never share these files with another project.
2. [Capture a stock count](#capture-a-stock-count) for a staff member with change permission. In admin, select that report and choose **Start or retry one forecast**. Wait for `pending` and note its ID. You can now stop Django.
3. Run `python manage.py local_forecast --report 1` with the ID you noted. The command matches the request key, run and stock. It leaves other waiting jobs alone.
4. Reopen admin and choose **Check one forecast without submitting**, then **Download completed forecasts as CSV**.

**Lost the worker's reply?** Django still shows `pending` until staff check the forecast. Run `python manage.py local_forecast --status 1` with that pending report's ID. This reads both databases without running the forecast or changing the report.

- **Result saved** means you can go straight to step 4.
- **No result saved** can mean the worker is still running. Repeat step 3 only after it stops.
- If the calculation changed, restore the original `first_worker/local.py` and optional `model.py` and restart the worker before pickup. You can still collect a result saved before the edit.

The [worker](management/commands/local_forecast.py) refuses a hosted client. Each invocation computes at most one matching local report. Two workers can repeat the calculation. Use this demo only for repeatable local work without external effects. A production app needs its own dispatch and recovery policy.

## Download one report with Django Ninja

For an API client, the same URL returns a saved status or a private CSV. Try the [optional router](ninja_api.py) from `python/` using the environment above.

```sh
../.venv/bin/python -m pip install --only-binary=:all: django-ninja==1.8.0
../.venv/bin/python -B -m django test stock_reports.ninja_tests --settings=stock_reports.test_settings -v 2
```

The [tests](ninja_tests.py) lose a submission reply, retry the same report in admin and compare the API download with the admin CSV. Only the local fixture receives Jobs requests.

To use it in an existing Django Ninja API, register the router before mounting `api.urls`.

```python
from stock_reports.ninja_api import router

api.add_router("/reports", router)
```

With the API mounted at `/api/`, request `GET /api/reports/{report_id}/download` using your Django session. Use the saved report's primary key. The route checks the owner, staff status and current view or change permission on each request.

| Response | What to do |
| --- | --- |
| `202` JSON, `pending` | Use **Check one forecast** in admin to update the saved result. |
| `200` CSV | Save the attachment. Its columns match the admin download. |
| `409` JSON, `ready` or `unconfirmed` | Check the saved row. For an uncertain submission inspect Runs before deciding whether to retry. |
| `409` JSON, `failed`, `cancelled`, `timed_out` or `invalid` | Stop and inspect the report. No CSV is available. |
| `401` or `404` | Sign in or check access to this report. |

The GET only reads Django. Repeating it never submits, retries or checks a remote job.

## Use it in a development app

1. Keep `stock_reports`, [forecasts.py](../forecasts.py) and [inventory_api.py](../inventory_api.py) on your Python import path. Add `stock_reports` to the installed apps of a Django project with admin, authentication, CSRF protection and messages enabled. Use the project's settings and default database. The bundled test settings are for isolated tests only.
2. Generate and review the app's migration with `python manage.py makemigrations stock_reports`, then apply it to your development database with `python manage.py migrate`.
3. To run the [TypeScript inventory job](../../jobs/inventory.ts), follow the [development project setup](../README.md#connect-a-development-project) and check the estimate. In your server settings, construct the client from the reviewed version and a read and run key. The tests inject a fixture in its place.

```python
import os

from inventory_api import Inventory, Target

INVENTORY_API = Inventory(
    Target(os.environ["INVENTORY_WORKSPACE"], os.environ["INVENTORY_PROJECT"],
           os.environ["INVENTORY_VERSION"]),
    os.environ["JOBS_API_KEY"],
)
```

### Capture a stock count

Capture the approved owner's stock from your own database in the transaction that records the count. The app must check access to the item. Each call creates a new snapshot and independent request key. Keep the saved report ID with the count and reuse it for recovery.

```python
from stock_reports.models import StockReport

report = StockReport.capture(owner=request.user, item=42, stock=300)
```

Treat each snapshot as immutable. Keep corrections in new rows. The report is historical, so its capture time matters. Ownership here is the staff user. Applications with team membership or delegated access need to check those permissions again on each operation.

## Run, recover and download

- Grant view access to staff who can download their completed reports. Grant change access only to those allowed to spend project credit. The admin offers no form for editing a snapshot.
- Select **one** row and choose **Start or retry one forecast**. Only the stock, seed and trial count go into the calculation. The private request key is sent separately. A new run can consume credit.
- **Check one forecast** reads an existing run. If the state is `unconfirmed`, inspect Runs first. Only retry the same row within an hour when a late start is acceptable. An unconfirmed request may already be running.
- Select up to 120 completed rows and choose **Download completed forecasts as CSV**. A mixed selection containing an unavailable row is refused. Django builds the file locally from validated numbers.

[transaction.on_commit](https://docs.djangoproject.com/en/6.1/topics/db/transactions/#performing-actions-after-commit) discards the callback on rollback. The callback runs synchronously after commit and can add request latency. A process exit can prevent it from running. Inspect the saved row before retrying. For guaranteed unattended dispatch, use a durable outbox and reconciler. For small calculations, keep the computation local.
