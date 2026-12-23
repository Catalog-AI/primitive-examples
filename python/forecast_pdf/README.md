# Generate a PDF after FastAPI stops

A shop wants a stock report it can download again. Finish an approved
forecast with the API offline, keep the PDF in SQLite and recover the
same bytes in a new terminal. This example runs locally on synthetic
data with Python 3.11+, Git and uv. Use a private folder on macOS or
Linux with SQLite and hard links.

## Include the script when creating a project

Review the [starter](../first_worker/README.md#create-an-editable-project) and the [PDF script](forecast_pdf.py). In a new private directory outside any uv workspace, run

```sh
uvx --isolated --from 'git+https://github.com/primitivesystemsdev/examples.git@835102e4cc923c1a227e8373bdd17cffe2340f5c#subdirectory=python' primitive-forecast-init --with-pdf stock
cd stock
```

The generator includes `forecast_pdf.py` and leaves the app dependencies
unchanged. The first PDF build installs ReportLab separately. Skip the manual
download below. Follow the generated README to approve one forecast, then
build and save after the worker exits.

## Add one file

Already have an [editable starter](../first_worker/README.md#create-an-editable-project)
from uvx or Copier? Open that folder and keep its database. Skip this step
if it already contains `forecast_pdf.py`.

Review [forecast_pdf.py](https://github.com/primitivesystemsdev/examples/blob/835102e4cc923c1a227e8373bdd17cffe2340f5c/python/forecast_pdf/forecast_pdf.py) and save it beside `forecasts.py`
using **Download raw file** on GitHub. The first build uses uv to install
ReportLab in a separate environment. The starter dependencies stay unchanged.

## Export a finished shop.py forecast without HTTP

Already followed [the starter’s no-HTTP walkthrough](../first_worker/PROJECT.md#run-the-worker-without-http)?
Use the stock revision you kept from `shop.py prepare`. In a new terminal,
set `revision` to that saved value. Check for `succeeded` before building.

```sh
python3 shop.py status "$revision"
```

```sh
uv run --script forecast_pdf.py build --revision "$revision"
python3 forecast_pdf.py save --revision "$revision"
```

With `--revision`, both commands use the completed result. Neither approves
nor runs a forecast. If the build reply was lost, try `save` with the same
revision first. A successful save writes `stock-risk.pdf` and prints the
same SHA-256 as the build. Move an earlier download before saving again.

## Approve, build and recover

Using FastAPI? If you already approved the forecast, skip to the build.
If you [started a waiting worker](../first_worker/PROJECT.md#start-the-worker-before-approval),
let it finish first. The build can finish pending work on its own.
For a Copier project, use its README commands to serve, check and approve.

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
