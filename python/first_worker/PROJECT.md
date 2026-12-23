# A FastAPI forecast that survives a restart

Already have a Python app? [Run the worker without HTTP](#run-the-worker-without-http).

For the FastAPI walkthrough, open the folder created by `primitive-forecast-init` in two terminals.
Use Python 3.11+ with SQLite and uv. The first run installs dependencies.
Keep `first-worker.sqlite` private. It stores the request, result and
both local grants. To have a worker waiting when you approve, choose
[start the worker before approval](#start-the-worker-before-approval)
instead of starting one manually in step 3.

1. Start the API with `uv run python -m first_worker serve`.
2. In the other terminal, run `uv run python -m first_worker status`.
   Check the stock count. To approve the 100,000-month simulation, run
   `uv run python -m first_worker approve-local`. Keep the 202 status path.
3. Stop the API with Ctrl+C. Run `uv run python -m first_worker work`.
4. Restart the API and run `uv run python -m first_worker status` again at
   least five seconds after approval. Check the original path for success.
   If you lost the approval reply,
   [check the local receipt](#recover-a-missing-local-receipt).

To capture just the result JSON, leave the server running and use
`uv run python -m first_worker status --wait 60` for step 4 after the initial
five seconds. It only checks your existing forecast. Exit 3 means there was
no final answer within the polling budget. You can check again without
approving another request.

The default 300 units give 49,415 stockouts. To change the starting count,
edit `300` in `init` in `first_worker/local.py` before the first start.
Existing databases keep their saved count.

## Start the worker before approval

To start work as soon as approval arrives, run step 1 in a fresh project.
Check that the forecast is `ready`. Before approving, open another terminal
in the same project and run

```sh
python3 -m first_worker work --wait-for-approval 60
```

Leave it open. When ready, run `uv run python -m first_worker approve-local`
once in the original client terminal. Keep the 202 status path. You can
stop the API now. Skip the manual `work` command in step 3. This worker
already watches the revision in SQLite and exits after printing its result.
Restart the API and check the original path as in step 4.
Keep `--background-tasks` off and run one worker.

The limit is 1 to 3,600 seconds to observe approval. The calculation can
finish later. Exit 3 means the wait expired. Ctrl+C or SIGTERM stops the
worker. Check status before restarting. If `pending`, use `work` once.
Review `unconfirmed` before taking any further action. The separate
`shop.py` example below uses its own revision and command sequence.

## Save a PDF with the API stopped

For the stock example generated with `--with-pdf`, wait for `succeeded`
and the worker to exit. Stop the API. For the FastAPI walkthrough, run

```sh
uv run --script forecast_pdf.py build
python3 forecast_pdf.py save
```

The build stores the report in SQLite. It can also finish pending work
if you run it early. For `shop.py`, append `--revision "$revision"` to
both commands after checking status. With that option only a finished
forecast can be exported.

The first build installs ReportLab separately. Keep `stock-risk.pdf`
private. If the build reply is lost, try `save` first. It only reads
SQLite and refuses to overwrite an existing download.

## Run the worker without HTTP

For an existing Python app, keep the caller and worker in separate processes
with access to one private SQLite file. This exercise only needs Python 3.11+
and SQLite. Start in a private, fresh copy. Save this as `shop.py` beside
`first_worker/`. Each action runs once and exits.

```python
import sys
from pathlib import Path

from first_worker import local

database = Path("first-worker.sqlite")

def main():
    match sys.argv[1:]:
        case ["prepare"]:
            print(local.init(database))
        case ["approve", revision]:
            print(local.approve(database, revision))
        case ["work", revision]:
            if local.status(database, revision)["state"] == "pending":
                local.work(database, revision)
        case ["status", revision]:
            print(local.status(database, revision))
        case _:
            raise SystemExit("Use prepare, or approve, work or status with a revision.")


if __name__ == "__main__":
    try:
        main()
    except local.CalculationChanged as error:
        raise SystemExit(str(error)) from None
```

From the same directory in Bash or Zsh, prepare the stock count once.
Keep the revision in your app before approving this calculation. Stop on
any error. If `prepare` loses its reply,
[recover the revision](#recover-a-missing-local-receipt).

```sh
revision=$(python3 shop.py prepare)
echo "$revision"
python3 shop.py status "$revision"
python3 shop.py approve "$revision"
python3 shop.py work "$revision"
python3 shop.py status "$revision"
```

Expect `ready`, `pending` and then `succeeded` with 49,415 stockouts.
Only `approve` requests work. A later `work` skips a saved answer. If the
worker stops before saving, resume with `work` for that revision using the
original code. For `unconfirmed`,
[check the local receipt](#recover-a-missing-local-receipt).

Already have a pure forecast function? In a fresh project outside your app,
copy that one function into `first_worker/model.py`. Keep app startup, database
access and secrets out of it. In `first_worker/local.py` replace `calculate` with

```python
def calculate(stock):
    from .model import forecast

    return forecast(stock)
```

Before `prepare`, check the [forecast contract](#change-the-simulation) on
a known synthetic input. Run this from the generated folder. It opens no
database. Compare all three values with your fixture and later saved result.

```sh
python3 -E -B -c '
from first_worker.local import calculate
from forecasts import _validated_output
print(_validated_output(calculate(300), 300))'
```

The relative import selects your copy even if the app also has a `model.py`.
Use one implementation per database.
Never accept code or a module name from a request.
These helpers assume one synthetic shop. Authorize reads and approvals in
your own app and keep the database private.

## Recover a missing local receipt

Keep the original private project and stop the API and worker. If you
lost the reply from `prepare` or approval, check the saved app state.

```sh
python3 -m first_worker receipt
```

This read-only command prints the shop's revision and last recorded state.
It does not contact a service or refresh the result. Save the revision
before continuing. If the state is `ready`, use the normal approval step
only if you want to start the job. For `pending` or `succeeded`, check
status first. A result may already be waiting.

Only for `unconfirmed`, check that you approved this revision and that
the original files are in place. To link an existing local acceptance,
replace `REVISION` with that exact revision and run

```sh
python3 -m first_worker receipt --recover REVISION
```

This never approves, submits or calculates. It needs both the original
approval and a matching job in this demo's SQLite file. Repeating it
can recover a lost reply. If it reports `pending`, run the command for
your project with the same revision.

- For the Python caller, run `python3 shop.py work REVISION`.
- For the FastAPI example, run `python3 -m first_worker work`.

If recovery fails, stop and review the original approval. Do not approve
again to recover a receipt.

## Change the simulation

Use a fresh project so you can check the result before creating a request.
Run `calculate(stock)` in `first_worker/local.py` with a sample count.
You can do this without starting the server or writing a database.

```sh
uv run python -B -c "from first_worker.local import calculate; print(calculate(300))"
```

Before editing the file, check the answer.

```text
{'trials': 100000, 'stockouts': 49415, 'totalShortfall': 1319085}
```

In `calculate`, change `seed * 21` to `seed * 20`. Each day now has up to 19
sales. Run the command again. At 300 units the forecast falls from 49,415
stockouts to 31,002 and the total shortfall falls to 645,685 units.

Keep the input and result within these limits.

- **Input:** a whole number from 0 to 10,000. The app checks this when it
  records stock. Calling `calculate` directly skips that check.
- **Demand:** a whole number from 0 to 600 each month, for 100,000 months.
- **Result:** exactly these three integer fields.
  - `trials` is always 100000.
  - `stockouts` counts months when demand exceeds stock, from 0 to 100000.
  - `totalShortfall` adds up the unmet units. It is at least `stockouts` and
    at most `stockouts * max(0, 600 - stock)`.
- **Repeatable:** the same input gives the same result. Keep the fixed seed
  and avoid files, network calls and other side effects.

The app rejects any other result fields or values outside these limits.

Follow steps 1 to 4 to check the edit across a restart. The result should
match the direct call. Finished requests keep their saved results. Use a
new project for a different calculation and keep the old database private.

### If the calculation changes

The first `serve` or `prepare` records the exact bytes of `first_worker/local.py`
and, if present, `first_worker/model.py` as one digest. Even a comment changes
it. Other imports, installed packages and runtime behavior are outside this
check. Keep the reviewed environment and both files unchanged during work.

The preview uses `-B` to avoid writing a Python cache while you edit.
If you see `Stale Python cache`, use a clean copy of the same files without
`__pycache__` and restart. Keep the original database private.

A mismatch blocks new approval and pickup. Finished results stay readable.
For a pending job, restore the original project files and restart the processes.
Check `status` before using `work` on the same revision. Older databases have
no saved digest. Use the original reviewed project to finish those requests.
If you cannot verify it, leave the job pending. Test a new calculation in a
fresh folder with a fresh approval.

This is a local simulation with synthetic demand. Editing it doesn't change
or deploy a production job.

## Build your app

Edit `first_worker/app.py` to add routes. Before serving real users,
replace both demo grants with your own owner and approval checks.
The worker can repeat the calculation. Keep external effects out of it.
This project never needs a hosted job or key.
