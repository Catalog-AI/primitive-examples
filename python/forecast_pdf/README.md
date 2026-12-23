# Generate a PDF after FastAPI stops

A shop wants a stock report it can download again. Finish an approved
forecast with the API offline, keep the PDF in SQLite and recover the
same bytes in a new terminal. This example runs locally on synthetic
data with Python 3.11+, Git and uv. Use a private folder on macOS or
Linux with SQLite and hard links.

## Add one file

Already have an [editable starter](../first_worker/README.md#create-an-editable-project)
from uvx or Copier? Open that folder and keep its database. Otherwise
start in a new directory.

```sh
uvx --isolated --from 'git+https://github.com/primitivesystemsdev/examples.git@708ae8403abca45acf64bc3fa5983c0482e46424#subdirectory=python' primitive-forecast-init stock
cd stock
```

Review [forecast_pdf.py](forecast_pdf.py) and save it beside `forecasts.py`
using **Download raw file** on GitHub. The first build uses uv to install
ReportLab in a separate environment. The starter dependencies stay unchanged.

## Approve, build and recover

If you already approved this forecast, skip to the build. For a Copier
project, use its README commands to serve, check and approve.

1. In the app folder run `uv run python -m first_worker serve`.
2. In a second terminal in that folder run `uv run python -m first_worker status`.
   Check the starting stock. To approve one simulation, run
   `uv run python -m first_worker approve-local`. Keep the 202 status path.
   If the reply is lost, check status before retrying.
3. Stop FastAPI with Ctrl+C. Build the report in the app folder.

```sh
uv run --script forecast_pdf.py build
```

Close that terminal. From the same folder in a fresh terminal, run

```sh
python3 forecast_pdf.py save
```

Open `stock-risk.pdf`. With 300 units, demand exceeded stock in 49,415
of 100,000 simulated months. The two commands print the same SHA-256.
Move an existing download before saving another copy.

If the build reply was lost, **try save first**. It reads SQLite without
ReportLab, a running API or a network connection. If the PDF is missing,
repeat the build for the same approval. The calculation can finish before
the PDF does. The build stores the bytes, digest and source together under
one revision. A conflicting rebuild stops and keeps the original. A stock
transfer or revision change blocks recovery of the old report.

Keep the database private. The starter uses one demo shop, and anyone who
can read the file can read the report and both local grants. Real downloads
need your own account and ownership checks.

## Test from a repository checkout

Run from `python/`. The test exits after the database commit, before the
caller gets a reply. A second process saves the PDF without site packages.

```sh
uv run --no-project --with reportlab==5.2.0 --with pypdf==7.4.2 python -m unittest -v forecast_pdf.test_receipt
```
