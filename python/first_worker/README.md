# Start a FastAPI job and pick it up after the server stops

For a short callback you can afford to lose when FastAPI stops, start with [BackgroundTasks](https://fastapi.tiangolo.com/tutorial/background-tasks/). If a report has to survive a restart, save the request before returning 202. A separate worker can finish it later. You can also [try the built-in callback on a saved request](#can-fastapi-backgroundtasks-pick-up-the-job).

**Already have sign-in and PostgreSQL?** [Queue an invoice report in your app database](../postgres_reports/README.md). The API and worker can run on different machines. [Try two workers](../postgres_reports/README.md#try-it-with-two-workers) on a disposable database. While one holds a row lock, the other can finish a different owner’s report.

If the POST reply goes missing, GET the original report URL as the same owner. Two owners can both use `march` and see only their own results. For a first worker on one machine with persistent disk, [use SQLite](#add-a-worker-to-an-existing-fastapi-app).

**Starting a new app?** Use the [FastAPI background worker template](https://github.com/primitivesystemsdev/fastapi-background-worker). From the root of a fresh copy, run this with Python 3.11+ and uv. The first run may download dependencies.

```sh
uv run --locked --group demo python -B test_restart.py
```

The app saves a request and exits. A second process finds it still pending. A worker matches a 125-cent payment to two invoices. A fresh app reads `{"minimumInvoices": 2}`. The test removes its temporary queue when it finishes.

To keep a worker running between requests, [start the template’s foreground worker](https://github.com/primitivesystemsdev/fastapi-background-worker/blob/2aa8d445c257147364a481c7a9cef789ef5ee0c9/README.md#start-the-worker-before-the-request) before approving a payment. Choose one job or keep taking approved jobs until you stop it. The worker can process jobs for every owner in the queue. The template includes `run_worker.py`. For a fresh GitHub CLI project, [add it with v1.2.0](#add-a-worker-to-an-existing-fastapi-app).

If the page stays open, [stream the job status with FastAPI](https://github.com/primitivesystemsdev/fastapi-background-worker/blob/6e8751e62acca840458cacf2ec8fea3f0a8c713e/README.md#stream-a-saved-report-with-fastapi). When the page reopens, read the saved receipt. Closing the stream leaves the worker running.

**Prefer a CLI?** [Review the FastAPI skill](../../skills/first-fastapi-worker/SKILL.md) and [get the install commands for your coding agent](https://primitivesystemsdev.github.io/examples/skills/#first-fastapi-worker). You can also [try the forecast with uvx](#try-it-from-github-with-uv). A shop has 300 units in stock. How often would it run out over 100,000 simulated months? Stop FastAPI **before any worker starts**, then run the calculation and retrieve the result at the original status URL.

The template and the forecast use Python 3.11+ and SQLite on one machine. Use persistent disk for requests you want to keep. No account or queue service is needed.

- **First Python job without a server?** [Download the sample ZIP](#run-a-batch-without-http) and run one batch with just Python and SQLite. Or [try your existing function with its packages](#try-an-existing-function-with-its-python-packages).
- **Already have FastAPI and sign-in?** [Mount a router in your app](#add-a-worker-to-an-existing-fastapi-app). Use your own owner and approval checks.
- **Already have handlers and approved invoice rows?** [Keep your routes and queue the report after commit](#already-have-the-approved-invoices-on-your-server).
- **Using the Full Stack FastAPI Template?** [Add a report for a signed-in user](full-stack-fastapi.md) and verify a second user cannot read it.
- **Using DuckDB?** [Keep a report current while the warehouse stays open](#keep-a-duckdb-report-current).
- **Have a calculation to run?** [Create a worker for your own function](#run-your-own-function). Use the command line or FastAPI. Edit one file before approving a batch.
- **Already have a Python app?** [Run the worker without an HTTP server](PROJECT.md#run-the-worker-without-http) using just Python and SQLite from this checkout.
- **[Download one wheel](#start-from-one-verified-wheel)** to create the project offline without Git or uv.
- **Have a weekly sales CSV?** [Create a FastAPI worker in one command](../stockroom-weekly.md#run-a-weekly-forecast-after-fastapi-stops) and check the ten-week estimate after a restart.
- **Have your own forecast?** [Replace the calculation and recover a lost reply](own-forecast.md). Compare the saved result with a known answer.
- **Using FastAPI dependencies in a worker?** [Close each SQLite reader, even after a failed lookup](scoped-worker.md) with `fastapi-injectable`.
- **[Share a trial in a uv project](uv-project.md)** with a locked dependency group and a private SQLite file outside the app.
- **[Create an editable project](#create-an-editable-project)** to get a new folder with 11 files, including the FastAPI app and worker.
- **Using Shiny for Python?** [Run the same forecast in a second process](../shiny_stock/README.md) when the result only needs to last for the current session.
- **Already have a Django admin app?** [Add stock reports to it](../stock_reports/README.md#use-it-in-a-development-app) and try a single local job.

## Add a worker to an existing FastAPI app

Keep quick calculations in the request. If an existing worker meets your
needs, reuse it. For a slow, repeatable calculation on one machine, try
this router with your app’s sign-in. Each request can carry different
inputs. Two customers can use the ID `march` and see different invoice
counts after a restart.

Choose one setup. Use CPython 3.11+ with SQLite and Bash or Zsh.
Use the same interpreter for setup, `init` and `work`. These examples
call it `python3`.

**With GitHub CLI**, use macOS or Linux with `env -S` and Python 3.11 to
3.14. Check `gh extension list` first. If the extension is missing,
[review and install v1.2.0](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/a719222ab94e42b4eafa2e36e28f0df45882bdf4/README.md#install)
(`a719222a`). Keep a verified v1.1.0 (`6884c3a3`) for `compare`, `demo`,
`init` and `check`, or v1.0.0 for `demo`, `init` and `check`. To see what
happens after a 202, [compare the callback with a saved job](../../worker-pilot/fastapi/README.md#compare-backgroundtasks-with-a-saved-request)
in v1.1.0 or v1.2.0. That command also needs FastAPI and Pydantic 2.

The demo uses the Python standard library. It saves a synthetic request,
closes the submitting process and reads the same job after a worker runs.

```sh
gh fastapi-worker demo
```

Expect `march` to go from `pending` to `succeeded` with `minimumInvoices` of 2.
To try the FastAPI routes, create the project in an empty private directory.

```sh
gh fastapi-worker init &&
gh fastapi-worker check
```

This creates the same eight files as the wheel and checks them against
the installed example. Extra files are ignored. Keep an existing
`report_jobs/` and skip setup.

For a worker that [waits for new requests](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/a719222ab94e42b4eafa2e36e28f0df45882bdf4/README.md#wait-for-a-new-request),
use v1.2.0. In the same fresh project, run this before editing any files.

```sh
gh fastapi-worker add-runner &&
gh fastapi-worker check-runner
```

This adds and verifies `run_worker.py`. It starts nothing.
[Try it in two terminals](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/a719222ab94e42b4eafa2e36e28f0df45882bdf4/README.md#try-it-in-two-terminals)
with synthetic data. For a real queue, the operator decides when to start
the worker. Run one per existing private queue on a persistent local disk.
It can take approved work from every owner. `--max-jobs 1` can wait
indefinitely for new work.

Skip the other setup methods and [test the generated router](#test-the-generated-router).

**With the wheel**, review the [source](https://github.com/primitivesystemsdev/examples/tree/7a792edfdb6cb46215153c2c6254fbc4ffa602a6/python)
and download [the 0.0.4 wheel](https://github.com/primitivesystemsdev/examples/releases/download/python-worker-7a792edf/primitive_fastapi_forecast_demo-0.0.4-py3-none-any.whl)
into an empty private directory outside your app. Check the digest against
a trusted copy. In that directory, verify the wheel with `shasum` and
create `report_jobs/` using only the standard library. To list the options
without creating any files, replace `report_jobs --app-jobs` with `--help` below.

```sh
wheel=primitive_fastapi_forecast_demo-0.0.4-py3-none-any.whl
printf '%s  %s\n' 'e206f96f260eebabd980bd18f210cf0a29a7c01328be5a2234241b1a58fc210f' "$wheel" |
  shasum -a 256 -c - &&
  env -u PYTHONHOME PYTHONPATH="./$wheel" python3 -BPS -c 'from first_worker.scaffold import main; main()' report_jobs --app-jobs
```

**From a checkout**, run this instead at the repository root.

```sh
demo=$(mktemp -d "$HOME/report-demo.XXXXXX") &&
  mkdir "$demo/report_jobs" &&
  cp python/LICENSE python/first_worker/app_jobs/{*.py,README.md} "$demo/report_jobs/" &&
  cd "$demo"
```

### Test the generated router

Continue only after setup succeeds. Stay in the parent
of `report_jobs/`. If your Python environment already has FastAPI, Pydantic 2
and HTTPX, run these synthetic tests offline.

```sh
python3 -EB -m unittest -v report_jobs.test_jobs
```

Otherwise, run the same tests in isolation with uv. This may download dependencies.

```sh
uv run --isolated --no-project --with fastapi==0.168.3 --with httpx==0.29.0 \
  python -EB -m unittest -v report_jobs.test_jobs
```

Expect five passing tests.
[Connect the router](app_jobs/README.md#connect-your-existing-app)
only after wiring your own authentication and approval checks. Use a fresh,
private SQLite file on one persistent local disk. Give both processes the
same absolute `REPORT_DB` and run one worker at a time. A crash can repeat
the calculation. If the reply is lost, GET the saved path as the same owner.
Match `revision` and `inputSha256` to the approval. Never approve again
just to recover the reply.

**Upgrading a worker with pending jobs?** From the folder containing
`report_jobs/`, check the replacement before pickup. This reads the
calculation file without importing it or opening the queue.

```sh
python3 -ISB -c 'import hashlib, pathlib
print(hashlib.sha256(pathlib.Path("report_jobs/calculation.py").read_bytes()).hexdigest())'
```

Compare the printed hash with `revision` on the original approved receipt.
Even changing line endings changes the revision. If the hashes differ,
stop the replacement and use the original reviewed worker and environment
with the same absolute `REPORT_DB`. Never reinitialize or resubmit to recover.

When only work for other revisions is pending, the 0.0.4 worker
[exits with status 1](app_jobs/README.md#recover-work-left-by-an-upgrade).
The 0.0.3 worker can exit successfully in that situation. Check the original
receipt before treating the queue as empty.

### Already have the approved invoices on your server?

Skip the router. Keep your synchronous handlers, sign-in and CSRF checks, and
[follow the starter's guide](https://github.com/primitivesystemsdev/fastapi-background-worker/blob/faf8fee484daf790b4efff94d941401389cb1d72/README.md#already-have-the-invoices-on-your-server).
Generate `report_jobs/` from the 0.0.4 wheel as above and leave it unchanged.
Review [handoff.py](https://github.com/primitivesystemsdev/fastapi-background-worker/blob/faf8fee484daf790b4efff94d941401389cb1d72/handoff.py),
which is not in the wheel, and check its SHA-256
(`59c592967229c94d925d936fa2992ad33244dd7b9ed9777a66533d7c9012806a`).
With permission to change the app, copy only that file beside `report_jobs/`
to use `ReportHandoff`. You don't need extra routes or auth changes.

Load the immutable revision and ordered, approved batch from the signed-in
owner's stored payment request. Finish the app transaction before calling
`reports.submit(owner, key, row.revision, row.batch)`. Even
`return reports.submit(...)` inside `with db:` runs before the commit.
Keep the queue in a separate private SQLite file.

To check a lost POST reply, call
`reports.receipt(owner, key, row.revision, row.batch)` with the original input.
It needs no fresh grant. Stop if the receipt is missing, mismatched or
unavailable. A committed payment alone doesn't prove the request was queued.
Run [the payment test](https://github.com/primitivesystemsdev/fastapi-background-worker/blob/faf8fee484daf790b4efff94d941401389cb1d72/test_payment_commit.py)
inside the starter to see what happens when a commit fails or the queue
is unavailable after commit. Keep `test_handoff.py` there too. It imports
the starter’s demo app.

Using NiceGUI? [Reopen the match after a restart](https://github.com/primitivesystemsdev/fastapi-background-worker/tree/e7f457261dff3d25f323044002b9c7bf89a3338c/nicegui_match)
in the full starter checkout. Two customers can both have a payment called
`close`. The app checks the signed-in owner before saving and again before
displaying the answer. The test uses simulated sessions and a temporary
queue. NiceGUI and the panel are optional and separate from the wheel.

If a report needs to finish while your machine is offline,
[compare the Python worker with a TypeScript job](../../examples/fastapi-match/README.md).
Run the same payment through both, then check the credit needed for a
hosted run before uploading anything.

### Download a saved invoice PDF

What if the customer closes the tab and comes back after a deploy?
Use the [full FastAPI starter at this commit](https://github.com/primitivesystemsdev/fastapi-background-worker/tree/1a832dbaf0989403a30b15d0c7a11004501f9fc7/pdf_export).
From its repository root, try a 125-cent payment in separate processes.
Setup may download packages. The wheel and Copier starter omit this example.

```sh
uv run --locked --group demo --with reportlab==5.2.0 --with pypdf==7.4.2 python -B -m pdf_export.test_restart
```

The request starts as `pending`. The worker calculates the answer, two
invoices. The download still returns 202 with `awaiting_pdf`. A second
step saves the PDF in the same private SQLite database. The test drops
that reply, starts a fresh app and checks the downloaded bytes.

To keep the file, run the same command with `pdf_export.try_report` in
place of `pdf_export.test_restart` on macOS or Linux. This starts a new
synthetic trial. Open `march-sample.pdf` in the repository root. The
[trial](https://github.com/primitivesystemsdev/fastapi-background-worker/tree/1a832dbaf0989403a30b15d0c7a11004501f9fc7/pdf_export#keep-the-pdf-you-downloaded)
needs a directory that supports hard links and leaves existing files alone.

In your app, authorize the payment every time the customer visits.
Use its original owner, request ID, revision and batch. A GET should
never queue work or render a file. For a stock forecast instead,
[use the forecast PDF script](#include-the-pdf-script).

### Keep a DuckDB report current

If your app has a local [DuckDB file open for writing](https://duckdb.org/docs/2.0/connect/concurrency.html),
keep the query in that process. Give the worker the approved amounts in a
separate SQLite queue. It never opens the warehouse.

Try it without a checkout, an account or a FastAPI install. Use CPython 3.14
with SQLite, Bash or Zsh and `shasum`. Review the [worker source](https://github.com/primitivesystemsdev/examples/tree/7a792edfdb6cb46215153c2c6254fbc4ffa602a6/python)
and [report](https://github.com/primitivesystemsdev/examples/blob/b357a595060e884f4aee8b1eb41d36cd91db6b48/python/first_worker/duckdb_report.py). Save both downloads in a new private folder.

- [The 0.0.4 wheel](https://github.com/primitivesystemsdev/examples/releases/download/python-worker-7a792edf/primitive_fastapi_forecast_demo-0.0.4-py3-none-any.whl)
- [The raw script](https://raw.githubusercontent.com/primitivesystemsdev/examples/b357a595060e884f4aee8b1eb41d36cd91db6b48/python/first_worker/duckdb_report.py) as `duckdb_report.py`

From that folder, verify both files and generate `report_jobs/` once.
Stop on any error. The generator refuses an existing folder.

```sh
wheel=primitive_fastapi_forecast_demo-0.0.4-py3-none-any.whl
printf '%s  %s\n' \
  'e206f96f260eebabd980bd18f210cf0a29a7c01328be5a2234241b1a58fc210f' "$wheel" \
  'c56b922d17af6a7088fc26a722157a828548e808d10484dc7aa2c2bca29b0581' duckdb_report.py |
  shasum -a 256 -c - &&
  env -u PYTHONHOME PYTHONPATH="./$wheel" python3 -BPS -c 'from first_worker.scaffold import main; main()' report_jobs --app-jobs
```

Run the synthetic report with uv (may download DuckDB), or use
`python3 -EB duckdb_report.py` if DuckDB 2.0.1 is already installed.

```sh
uv run --isolated --no-project --python 3.14 --with duckdb==2.0.1 python -EB duckdb_report.py
```

To rerun it elsewhere, move `duckdb_report.py` and `report_jobs/` together.
You can leave the wheel behind.

First, 50 and 75 cents cover the payment. Expect `minimumInvoices` of 2. A new
125-cent invoice covers it alone. Expect `Stale after refresh`. The app
withholds the old count and rejects the old approval. The test deletes both
temporary databases.

Keep the original SQLite queue across restarts. Give independent apps
separate queues. Two warehouses can match the same receipt if they share
a queue and reuse the same owner ID, request ID, calculation revision and
ordered amounts. The receipt doesn't identify the warehouse or customer.

In an app, use your signed-in owner and a saved approval for the exact request
ID, calculation revision and ordered inputs. Run the worker separately. On
refresh, compare the receipt with a fresh query. This example reads up to 101
rows and refuses more than 100 invoices. It checks the amounts at query time.
It doesn't identify invoices or guarantee a later write is safe. A changed
request needs a new ID and approval.

## Run your own function

Use this path for a single trusted batch that returns named integer totals.
You can edit the input and the calculation in one Python file. If your app
already has a worker that can finish this job, start there.
For a terminal-only batch, [skip the wheel](#run-a-batch-without-http).

Download [the 0.0.1 wheel](https://github.com/primitivesystemsdev/examples/releases/download/python-worker-fd7519f4/primitive_fastapi_forecast_demo-0.0.1-py3-none-any.whl)
into an empty private directory outside your app. Use Bash or Zsh, CPython
3.11+ with SQLite, and `shasum`. Review the
[pinned source](https://github.com/primitivesystemsdev/examples/tree/fd7519f4472d08dab4a202c5c0379cceda1b114b/python).
Check the digest against a trusted copy before running the generator.

```sh
wheel=primitive_fastapi_forecast_demo-0.0.1-py3-none-any.whl
check_calculation_wheel() {
  printf '%s  %s\n' 'ea6a5ef5d027f4a378414700f2dc27fd57f5f04f857e4c5c7fbed4de572c2592' "$wheel" | shasum -a 256 -c -
}
check_calculation_wheel &&
  PYTHONPATH="./$wheel" python3 -BPS -c 'from first_worker.scaffold import main; main()' my-worker --calculation
```

### Run a batch without HTTP

**Already saved a batch?** Skip setup. Stay in its original folder on the same
disk, keep the saved revision and start at `receipt` below. Don't prepare or
approve again.

For a new batch, [download the example](https://github.com/primitivesystemsdev/examples/releases/tag/python-batch-0e1ad15e) or use the
commands below. The ZIP includes `run_batch.py`, the timesheet and the
calculation. Use Bash or Zsh, `curl`, `shasum` and Python 3.11+ with SQLite.
The walkthrough passed on macOS with Python 3.11 through 3.15.

```sh
batch=$(mktemp -d "$HOME/python-batch.XXXXXX") && cd "$batch" &&
  curl -qfsSL --proto '=https' --proto-redir '=https' -o first-python-batch.zip 'https://github.com/primitivesystemsdev/examples/releases/download/python-batch-0e1ad15e/first-python-batch.zip' &&
  printf '%s  %s\n' 'cb04fa31bd7037adbb9f428e6e82195ad35a80854304b832aead75340e2ae076' first-python-batch.zip |
  shasum -a 256 -c - &&
  python3 -ISB -m zipfile -e first-python-batch.zip . &&
  cd first-python-batch && pwd -P
```

Stop on any error. The commands check the ZIP before extracting it.
Review `README.md`, `run_batch.py` and `first_worker/model.py` in the
printed folder. Stay there for the next step.

If you already generated `my-worker/` from the wheel, skip the ZIP.
Save [run_batch.py](run_batch.py) beside `first_worker/` in `my-worker/`,
review it and the timesheet, and enter `my-worker/`. If you started
FastAPI there, keep using the [API commands](#use-the-fastapi-endpoints).

#### Try an existing function with its Python packages

For the timesheet, [skip to preparation](#prepare-and-approve-one-batch).
For your own calculation, use a fresh folder from the [ZIP step](#run-a-batch-without-http).
Keep it outside your app, source control and synced directories. No server
or package installation is needed.

**Your Python code runs with your permissions, without a sandbox.** Review
the function, imports, top-level code and environment. Use synthetic input.
A crash can repeat work. Leave out payments, messages and other side effects.

If you need installed packages, activate your trusted virtual environment
and save its Python path. Check the printed path points into that environment.
Keep the path as printed, even if it's a symlink.

```sh
worker_python=$(python3 -ISB -c 'import sys; print(sys.executable)') &&
  printf '%s\n' "$worker_python"
```

In a local editor, replace the private `first_worker/model.py` with your
function and helpers, one `INPUT` and a `calculate` wrapper. For example,
if you already use Pydantic 2, these entries should total 150 minutes.

```python
from pydantic import PositiveInt, validate_call


@validate_call
def total_minutes(entries: list[PositiveInt]) -> int:
    return sum(entries)


INPUT = [30, 45, 75]


def calculate(entries):
    return {"minutes": total_minutes(entries)}
```

If the function is already installed in your environment, replace the imports
and function definition with your reviewed import, such as
`from private_totals import total_minutes`. Keep `INPUT` and `calculate`.
Avoid importing your app's entry point. For a [standard-library example](BATCH.md#use-your-own-calculation),
try counting timeouts.

Return 1–24 named integer totals. The worker checks `first_worker/model.py`
and `first_worker/local.py` for changes. It cannot check your interpreter
or installed packages. Keep those unchanged until the job finishes.

#### Prepare and approve one batch

Use one private folder on persistent disk per batch and one worker.
Only the worker imports the model. Prepare once.

```sh
revision=$(python3 -EBS run_batch.py prepare) &&
  echo "$revision" &&
  python3 -EBS run_batch.py status "$revision"
```

Save the folder and revision. Expect `ready`. Only if you approve this
batch and calculation, run `python3 -EBS run_batch.py approve "$revision"`
once. You can close the shell without seeing the reply.

Back in that same folder, run `python3 -EBS -m first_worker receipt`.
Stop if the revision differs. For `unconfirmed`, stop the worker. Only if
you verified that exact approval, run
`python3 -EBS -m first_worker receipt --recover SAVED_REVISION` with the
saved revision. This links an existing acceptance. Stop on failure.
Never approve again to recover a reply.

For `pending` or `succeeded`, check the original revision first. Replace
`SAVED_REVISION` with the value you saved. Stop for any other state.

```sh
revision=SAVED_REVISION
python3 -EBS run_batch.py status "$revision"
```

`status` can recover a saved answer even if `receipt` still says `pending`.
For `succeeded`, read the result and stop. Only if still `pending` and the
previous worker has stopped, choose **one** pickup command.

For the timesheet or a standard-library function, run
`python3 -EBS run_batch.py work "$revision"`.

For installed packages, restore `worker_python` to the saved absolute path
if you opened a new shell. Lowercase `-s` skips the user site but allows
the virtual environment's packages. Uppercase `-S` hides them.

```sh
"$worker_python" -EBs run_batch.py work "$revision"
```

If the reply disappears, repeat the `status` command. Reading a saved
answer needs no application packages. Expect 75 minutes, 13,500 cents
and one duplicate for the timesheet, or `{"minutes": 150}` for the Pydantic
example. If you see `Calculation failed or returned invalid totals`, check
the interpreter, flags and return values before retrying pending work.

Keep `calculation.sqlite` with the original files for recovery. Once the
answer matches, you can [add a router to your app](#add-a-worker-to-an-existing-fastapi-app)
for repeated requests. The trial stays separate.

### Use the FastAPI endpoints

Open `my-worker/README.md`. Its [two-terminal walkthrough](CALCULATION.md)
uses uv to install FastAPI. Try the timesheet unchanged. Save the receipt,
stop the server and run the worker separately. After restart, the original
path should return 75 minutes, 13,500 cents and one duplicate.

For a different calculation, create a fresh project and edit
`first_worker/model.py` before starting the API. The request carries no
code or batch. [Use the project environment](CALCULATION.md#use-a-different-calculation)
if your function imports installed packages. Keep the project and its
SQLite file private. The worker can repeat a calculation after a crash.

## Start from one verified wheel

To create the editable project without Git or a package install, download
[the Python wheel](https://github.com/primitivesystemsdev/examples/releases/download/python-worker-db3a27de/primitive_fastapi_forecast_demo-0.0.0-py3-none-any.whl)
to an empty private directory outside other projects. Open that directory in Bash
or Zsh with `shasum` and CPython 3.11+ with SQLite. Review the
[pinned source](https://github.com/primitivesystemsdev/examples/tree/db3a27deae01b0d5a84c44f75953ffe00c5deb88/python)
before running it. Use a trusted copy of these instructions. SHA-256
detects a damaged download. It cannot establish who published it.

```sh
wheel=primitive_fastapi_forecast_demo-0.0.0-py3-none-any.whl
check_forecast_wheel() {
  printf '%s  %s\n' 'c4546ccfcb13d163fe56141fc0017ef5c3bf761082884775e7db217ca7f622fe' "$wheel" | shasum -a 256 -c -
}
check_forecast_wheel &&
  PYTHONPATH="./$wheel" python3 -BPS -c 'from first_worker.scaffold import main; main()' my-worker
```

The temporary `PYTHONPATH` lets Python read this generator from the wheel.
It uses only the standard library. Setup refuses an existing destination
and starts no job. After success, open `my-worker/README.md`. Follow
**Run the worker without HTTP** for an offline trial, or use the FastAPI
steps to install dependencies. Both paths save private data in
`first-worker.sqlite`. Use a separate project for each.

This wheel adds [local receipt recovery](PROJECT.md#recover-a-missing-local-receipt).
The older Git pins below do not include that command. If you used the
previous wheel, [recover in your original project](https://github.com/primitivesystemsdev/examples/releases/tag/python-worker-db3a27de).

If you prefer uvx, keep the variable and function above and replace the
last two lines with this command. uvx can download the API dependencies
even for project creation.

```sh
check_forecast_wheel &&
  env -u PYTHONPATH -u PYTHONHOME uvx --isolated --from "./$wheel" primitive-forecast-init my-worker
```

## Try it from GitHub with uv

Review the [source](https://github.com/primitivesystemsdev/examples/tree/db3a27deae01b0d5a84c44f75953ffe00c5deb88/python) and download [this wheel](https://github.com/primitivesystemsdev/examples/releases/download/python-worker-db3a27de/primitive_fastapi_forecast_demo-0.0.0-py3-none-any.whl) to a new private directory outside your app. No project setup is needed. Use Python 3.11+ with SQLite, `shasum` and [uvx](https://docs.astral.sh/uv/guides/tools/). Even `receipt` needs the API dependencies cached or available to download.

In **both terminals**, open that same directory and define this Bash or Zsh helper. Keep the wheel and `first-worker.sqlite` there. The database holds both local grants.

```sh
run_local_forecast() {
  local wheel=primitive_fastapi_forecast_demo-0.0.0-py3-none-any.whl
  printf '%s  %s\n' 'c4546ccfcb13d163fe56141fc0017ef5c3bf761082884775e7db217ca7f622fe' "$wheel" |
    shasum -a 256 -c - >&2 &&
    env -u PYTHONPATH -u PYTHONHOME uvx --isolated --from "./$wheel" primitive-forecast "$@"
}
```

The helper checks the wheel before each run. It writes the check to stderr so you can capture the JSON from `receipt` and `work`. Without clearing `PYTHONPATH`, even `uvx --isolated` can import another project's `first_worker`. The wheel pins the sample code only.

1. In terminal 1, run `run_local_forecast serve`.
2. In terminal 2, run `run_local_forecast status`. Expect `ready` with 300 units. Save the GET path and its final segment, the revision. Only with approval, run `run_local_forecast approve-local` once. Expect HTTP 202 with that path in `Location`.
3. Stop terminal 1's server with Ctrl+C. In terminal 2, run `run_local_forecast receipt`. Check for the same revision and `pending`. Run `run_local_forecast work` while the API is down.
4. Restart `run_local_forecast serve`. In terminal 2, at least five seconds after approval, run `run_local_forecast status`. Expect `succeeded` at the original path with 49,415 stockouts.

**Lost the approval reply?** Stop the API and worker. Run `run_local_forecast receipt` in the original directory. It reads the last saved state without refreshing it. Match the revision to the one you saved before approval. Never approve again to recover a reply.

- For `succeeded`, restart the API and check status. Stop without another pickup.
- For `pending`, skip recovery and resume with step 3.
- Only for `unconfirmed`, confirm you approved this exact revision. Substitute the saved revision in `run_local_forecast receipt --recover REVISION` to link an existing local acceptance. Follow the returned state above. Exit 0 can mean it was already linked.
- For any other state, a mismatched revision, uncertain approval or failed recovery, stop and review.

## Keep a pending request with its calculation

On first setup the worker records the version of `first_worker/local.py` and the optional `first_worker/model.py`. If either changes before pickup, restore the original files and restart. [Check the saved revision](PROJECT.md#if-the-calculation-changes) before resuming. Keep other imports and packages stable. Test your edits in a new folder.

If a previous version created your database, use that same version to finish any pending requests. A database without a saved calculation version cannot establish which files you approved. You can still read finished results.

## Create an editable project

For an editable project with `receipt`, [use the verified wheel](#start-from-one-verified-wheel). To reproduce the [older Git setup](../../skills/first-fastapi-worker/SKILL.md#reproduce-the-earlier-git-project), review [the older source](https://github.com/primitivesystemsdev/examples/tree/835102e4cc923c1a227e8373bdd17cffe2340f5c/python) first. This version lacks `receipt`. With uv and Git, choose a **new** folder outside existing workspaces and run these commands from its parent.

```sh
uvx --isolated --from 'git+https://github.com/primitivesystemsdev/examples.git@835102e4cc923c1a227e8373bdd17cffe2340f5c#subdirectory=python' primitive-forecast-init my-worker
```

Only after setup succeeds, run `cd my-worker`.

The generator writes [the project](PROJECT.md) without starting a job. It refuses existing destinations. Pick one of the two paths below. To try both, generate a fresh folder for each because they use the same `first-worker.sqlite` file.

**Without a web server**, open the “Run the worker without HTTP” section in the generated `README.md`. Use Python 3.11+ to save, approve and run a forecast in separate processes.

**With FastAPI**, open the new project in two terminals. In the first, install once and use the local environment for this walkthrough. Stop on errors.

```sh
uv venv .venv &&
  uv pip install --python .venv/bin/python --only-binary :all: -r pyproject.toml
```

```sh
.venv/bin/python -E -m first_worker serve
```

In the second, run `.venv/bin/python -E -m first_worker status`. Save the GET path before approval. Follow the [FastAPI skill](../../skills/first-fastapi-worker/SKILL.md#run-the-sample) to approve one forecast and finish it after shutdown. For a lost reply in the wheel project, [check the receipt](../../skills/first-fastapi-worker/SKILL.md#recover-without-a-second-request). Edit `first_worker/app.py` to add your own routes.

### Include the PDF script

For a downloadable report, add `--with-pdf` before the new directory name in the pinned command above. See the [complete command for a fresh project](../forecast_pdf/README.md#include-the-script-when-creating-a-project).
This adds `forecast_pdf.py` and ignores the generated `stock-risk.pdf` in Git.
Follow the generated README to [start the worker before approval](PROJECT.md#start-the-worker-before-approval)
or [export a finished report](PROJECT.md#save-a-pdf-with-the-api-stopped).
The app still has the same dependencies. For an older project,
[add the script separately](../forecast_pdf/README.md#add-one-file).

### Keep local edits with Copier

Use [Copier](https://copier.readthedocs.io/en/stable/) with pip if you want to merge later template changes into your own Git project. Review [copier.yml](../../copier.yml) and the [tested template](https://github.com/primitivesystemsdev/examples/tree/835102e4cc923c1a227e8373bdd17cffe2340f5c/python). In Bash or Zsh, start outside existing workspaces.

```sh
STARTER_SHA=835102e4cc923c1a227e8373bdd17cffe2340f5c
if [[ ${STARTER_SHA:-} =~ ^[a-f0-9]{40}$ ]]; then
  mkdir -m 700 my-worker &&
    copier copy --vcs-ref="$STARTER_SHA" gh:primitivesystemsdev/examples my-worker
else
  echo 'Set STARTER_SHA to the full commit SHA first.' >&2
fi
```

Copier writes the same seven Python modules and records the commit in `.copier-answers.yml`. It runs no setup tasks. Open `my-worker/README.md` to try the forecast and see how to bring in updates after committing your edits.

## Run from a checkout

Only installation needs internet access for this route. Already have this repository? Start at terminal 1. For a small checkout, run these commands first.

```sh
git clone --depth 1 --filter=blob:none --sparse https://github.com/primitivesystemsdev/examples.git forecast-demo
cd forecast-demo
git sparse-checkout set python jobs
git rev-parse HEAD
```

This clone follows the default branch, so its commit can differ from the uvx pin. Review the code at the printed commit before continuing.

## Terminal 1 — serve the API

Start at the repository root. Use a clean working directory without a previous `python/first-worker.sqlite` database.

```sh
cd python
python3 -m venv .venv
.venv/bin/python -m pip install --only-binary=:all: fastapi==0.168.3 uvicorn==0.58.0
.venv/bin/python -m first_worker serve
```

## Terminal 2 — approve one local calculation

From the same repository root, check the stock. Run the second command only to approve this synthetic forecast with seed 41.

```sh
cd python
.venv/bin/python -m first_worker status
.venv/bin/python -m first_worker approve-local
```

The first GET shows `ready`. The POST returns `202`, a `Location` like `/forecasts/<revision>` and `Retry-After: 5`. The job and its receipt are saved. No worker has picked it up. After five seconds, run `.venv/bin/python -m first_worker status` again. HTTP 200 with `pending` means the status read worked and the result is still outstanding.

**Stop the API with Ctrl+C in terminal 1.** In terminal 2, run the worker once.

```sh
.venv/bin/python -m first_worker work
```

If you miss the output, repeat `work` in the same directory. It returns the saved result for this revision, even if a background task finished first. It leaves other requests alone. If you see `ready` or `unconfirmed`, check status before approving anything.

Restart `.venv/bin/python -m first_worker serve` in terminal 1. In terminal 2, use only GET.

```sh
.venv/bin/python -m first_worker status
```

The path stays the same even though the server picks a new loopback port. Expect `succeeded` with 49,415 stockout months and 1,319,085 units of total unmet demand. If you lose the POST response, check status first. An `unconfirmed` request needs review before any explicit retry.

## Give a dashboard the result without the queue

A viewer only needs the answer. Keep `first-worker.sqlite` and its local
grants in your project. Publish a small JSON file in a separate folder.

Use [a fresh wheel project](#start-from-one-verified-wheel) or the checkout
above. Follow the FastAPI steps through one approved local job and HTTP 202.
Stop the API. In the same directory, use this **instead of** the ordinary
`work` command, with Bash or Zsh and one writer.

```sh
(
  umask 077
  mkdir report &&
    python3 -EBS -m first_worker work > report/result.tmp &&
    mv report/result.tmp report/result.json
)
```

Check the file with `python3 -m json.tool report/result.json`. Give the
viewer only this file. Expect `"trials": 100000`,
`"stockouts": 49415` and `"totalShortfall": 1319085` with the default input.
The rename happens in one directory, so the viewer sees a complete file.
If the worker stops early, ignore `result.tmp`. Check the local receipt
before repeating `work` in the project with a fresh output directory.
Replaying a completed revision prints its saved answer. The viewer never
needs to approve work. Keep the report private too.

### Read the report in Streamlit

Once the worker exits, copy just the answer to the viewer. In a separate
private directory, save
the finished `result.json` alongside [`main.py` from our Streamlit demo](https://github.com/primitivesystemsdev/pythonguis-examples/blob/fbf05f698140394955043e863c3c79556e487f44/streamlit/demos/background-result/main.py).
Review the script. It looks for the file beside itself. Leave the database
and the rest of the worker project where they are.

In the viewer directory, use an empty Python 3.11+ virtual environment.
Installation downloads packages.

```sh
python -m pip install streamlit==1.69.0 &&
python -m streamlit run main.py --server.address 127.0.0.1
```

Expect the same three numbers after you stop and restart Streamlit.
Anyone who can open the page sees the same answer. This example uses
synthetic stock data. It does not check who owns the result.

## Start the worker before approval

From a checkout where `python3 -m first_worker work --help` lists
`--wait-for-approval`, start the API as above and check that the forecast
is `ready`. In a separate terminal in the same `python` directory, run

```sh
python3 -m first_worker work --wait-for-approval 60
```

Leave it open. When ready, approve once from terminal 2. The worker reads
SQLite locally, so the API can stop after the 202.
It prints the result JSON and exits after this one revision. A completed
revision returns its saved result. Keep `--background-tasks` off and run
only one worker.

Choose 1 to 3,600 seconds to observe approval. The calculation can finish later.
Exit 3 means this worker started nothing before the deadline. Check status
before deciding whether to run `work` again. Ctrl+C or SIGTERM stops the
worker. It never approves or retries. Older pinned projects still support
the original `work` step. The separate `status --wait` command only reads
HTTP status.

## Can FastAPI BackgroundTasks pick up the job?

[Choose when to stop the app](https://primitivesystemsdev.github.io/examples/fastapi/) or [run the comparison with Uvicorn](../../worker-pilot/fastapi/README.md). See what a separate worker can recover after the callback stops.

For a small, repeatable calculation, try this **instead of** the server
command in terminal 1. Start with a fresh demo and use the same approval
command in terminal 2.

```sh
.venv/bin/python -m first_worker serve --background-tasks
```

FastAPI sends the 202 after SQLite saves the request and receipt. It then
tries to calculate that revision in the API process. After five seconds,
use `status` to check the original URL. Normally you can see `succeeded`
without running a separate worker.

To wait from a script, let the first `Retry-After` interval pass after approval.
Run this in a checkout or Copier project with the server running.

```sh
.venv/bin/python -m first_worker status --wait 60
```

For an editable uv project, use `uv run python -m first_worker status --wait 60`.
The direct CLI accepts `run_local_forecast status --wait 60`.
The first GET runs immediately. Later checks follow `Retry-After`. Stdout has JSON on
success and is otherwise empty. Exit 0 means succeeded and 3 means no final state
before the deadline, so you can wait again. Exit 1 means stop and check `status`,
including for `ready` or `unconfirmed`. Waiting never approves or runs a forecast.

An abrupt stop can lose the callback, even after the calculation starts.
Restarting the API leaves unfinished work `pending`. If the callback has
stopped, run `.venv/bin/python -m first_worker work` once, then check
`status`. You don't need another POST. A graceful shutdown can wait
for callbacks, so Ctrl+C may leave a completed result.

For sustained CPU work, keep the separate worker. Background tasks share
the API process and provide no automatic retry after a crash.

## Use the pattern in an app

To reuse the HTTP routes, keep [the router](../forecast_routes.py), [receipt storage](../forecasts.py) and [Inventory client](../inventory_api.py) together. The [FastAPI app](app.py) shows where to connect the two dependencies. Identify the owner from your session on every read. Require separate permission for the exact revision and any spend on POST, with CSRF protection where applicable. Keep polling bounded and [follow the server delay](../README.md#how-do-i-poll-after-fastapi-returns-202).

The command-line client and server share `first-worker.sqlite` in the working directory. Anyone who can read it has both local grants. Keep it private and use one demo server. Replace the demo grants before serving users.

The [local worker](local.py) runs the seeded calculation from [inventory.ts](../../jobs/inventory.ts) in Python. Interrupting it before the result is saved leaves the job available for another `work`. Two workers could repeat the calculation. Use this pattern only for repeatable work with no external effects. For a hosted version, [connect a reviewed development project](../README.md#connect-a-development-project) separately. A hosted POST can use credit. Primitive runs the TypeScript job. Python stays in your app.
