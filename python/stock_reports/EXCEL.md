# Export finished Django admin jobs to Excel

A buyer needs the forecast in a spreadsheet. Run the 100,000 simulations in a worker, then let the buyer download the finished numbers from Django admin. The workbook has one row per selected forecast. Building the file takes place in the request and reads only completed results.

Use this with **django-import-export** when your first long-running job is the calculation. For a small report that already runs quickly, export it directly. For a large workbook, build and store the file in a separate job. This example holds at most 120 rows in memory.

## Make a workbook locally

[Download the 30 KB example](https://github.com/primitivesystemsdev/examples/releases/download/django-stock-b80dc26a/django-stock-reports.zip) and [verify the checksum](https://github.com/primitivesystemsdev/examples/releases/tag/django-stock-b80dc26a). Unzip it and open `django-stock-reports/README.md`. The archive includes the demo, worker and tests.

Use Python 3.13 or 3.14 with SQLite. Review [the demo](restart_demo.py), [the export action](workbook.py) and [the worker command](management/commands/local_forecast.py). Run these commands in the extracted folder or at a fresh checkout's root with no `.venv` or `stock-reports.xlsx`.

```sh
python3 -m venv .venv &&
.venv/bin/python -m pip install --only-binary=:all: Django==6.1.4 'django-import-export[xlsx]==4.4.8' openpyxl==3.1.5 &&
cd python &&
../.venv/bin/python -B -m stock_reports.restart_demo --xlsx ../stock-reports.xlsx
```

A synthetic buyer approves the request in Django. The web process records it and exits before pickup. A second process runs the forecast. The demo discards the worker's reply, reads the saved result in another process and downloads the CSV and workbook through the buyer’s account. No server, external account or key is needed. The temporary databases disappear on exit. The workbook stays at the path you chose. Use a new filename for another run.

Open **Stock reports** in the workbook. Filter by item 42. The capture time varies.

| Item | Stock | Trials | Stockouts | Shortfall |
| ---: | ---: | ---: | ---: | ---: |
| 42 | 300 | 100,000 | 49,415 | 1,319,085 |

The simulation ran out of stock in 49,415 months. The shortfall adds the missing units across all 100,000 months. The six columns match the CSV, including the capture time. Counts stay numeric so you can sort and sum them.

From `python/`, run the [download tests](workbook_tests.py) with the existing admin checks.

```sh
../.venv/bin/python -B -m django test stock_reports.tests stock_reports.workbook_tests --settings=stock_reports.test_settings
```

## Add the action to a development app

Set up [the stock report admin](README.md#use-it-in-a-development-app) and [local worker](README.md#pick-up-one-report-in-a-local-project) first. Install the Excel dependencies above in the development environment. Add this import to [admin.py](admin.py).

```python
from .workbook import download_workbook
```

Replace the `actions` line inside `StockReportAdmin`. Leave the other methods in place.

```python
    actions = ("start", "refresh", "download", download_workbook)
```

Select one or more finished rows and choose **Download completed forecasts as Excel**. This [admin action](https://docs.djangoproject.com/en/6.1/ref/contrib/admin/actions/) checks the buyer’s view permission and requires every selected ID to belong to that buyer. One pending or invalid result stops the whole download. Selecting across all pages is disabled.

The [export resource](https://django-import-export.readthedocs.io/en/latest/api_resources.html) receives only validated counts and timestamps. The workbook leaves out owner details, job identifiers and configuration. Keep this field list narrow when adapting it. Downloading again never schedules work. The [CSV-only setup](README.md#try-the-admin-actions-offline) still works without the Excel packages.
