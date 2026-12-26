---
name: first-fastapi-worker
description: Compare FastAPI BackgroundTasks with a first background worker for a report that must survive a restart. Test what happens to FastAPI background tasks on deploy. Try a SQLite job, an approved payment or a PDF download. Includes the Full Stack FastAPI Template, NiceGUI and a long-running task in Streamlit.
---

# Finish a FastAPI calculation after the server stops

**Already have a job or lost the reply?** Skip setup and demos. For an app using `report_jobs`, GET the original path as the same signed-in owner. For the v1.2.0 or v1.3.0 terminal sample, restore the saved absolute `REPORT_DB` and [read the original `march` receipt](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/85f12cf39281877a81163e333a1587f39a518a07/README.md#read-the-sample-receipt) from the same project. Match `id`, `revision` and `inputSha256` to the approval. Stop on a missing or mismatched receipt. Keep the original release. Never create a replacement queue, resubmit or approve again to recover a reply.

For the terminal ZIP with `run_batch.py`, [recover the batch](#recover-a-batch-reply). For FastAPI stock or fixed batches, [recover in the original project](#recover-without-a-second-request).

FastAPI background tasks run in the app process, so a deploy can interrupt them. Keep quick work in the request. Use `BackgroundTasks` for a short callback you can afford to lose. [Compare what survives an abrupt stop](https://primitivesystemsdev.github.io/examples/fastapi/) or [test it locally](#compare-backgroundtasks-locally).

Reuse an existing worker if it fits. Choose this local worker only for a pure calculation that can repeat after a crash. The app and worker need the same persistent disk on one machine. For a PDF download in an existing app, [use the saved invoice report](#build-an-invoice-pdf).

## Run the sample

Choose one path before downloading anything.

- **New app** — [edit a starter](#start-an-editable-app) and test a lost reply without opening a port.
- **NiceGUI** — [reopen an invoice match](https://github.com/primitivesystemsdev/fastapi-background-worker/tree/e7f457261dff3d25f323044002b9c7bf89a3338c/nicegui_match) after the UI exits. The test uses NiceGUI 4.2.0, simulated sessions and two owners with the same payment key. Use the linked starter checkout. The wheel and Copier project omit the panel.
- **Full Stack FastAPI Template** — [keep its sign-in and test two users](#use-the-full-stack-fastapi-template).
- **First invoice match** — [try a local worker](#add-a-worker-to-an-existing-fastapi-app) with uvx or GitHub CLI, or mount its router in an authenticated app.
- **Stored invoices** — [queue a batch after commit](#add-a-worker-to-an-existing-fastapi-app) from your existing handlers. On a shared queue, [finish just one owner’s report](#finish-one-approved-report).
- **Streamlit with a weekly CSV** — [compare two delivery dates](https://github.com/primitivesystemsdev/examples/blob/e8eae548cdc149db37161f39e7c05f79df351b52/python/stockroom/README.md#compare-an-on-time-delivery-with-a-delay-in-streamlit) before adding a worker. Get permission to download code, install Streamlit, read the file and open a local server. The planner queues nothing. Stop if the comparison is enough. If a job needs to finish after Streamlit stops, review the separate worker and get approval first.
- **One batch without HTTP** — [use Python and SQLite](#try-one-batch-without-http) without uv, a checkout or package installs.
- **One fixed batch over HTTP** — [run your own function](#run-your-own-function) returning named integer totals.
- **Forecast, stock PDF, standalone run or callback trial.** [Run the stock sample](#run-the-stock-forecast), optionally [testing BackgroundTasks](#test-backgroundtasks).

Use Python 3.11+ with SQLite. Some steps use uv for dependencies. The wheel commands assume macOS or Linux, `shasum` and Bash or Zsh. Stay within the developer’s authorization for downloads, installs and edits. Use a fresh private directory outside any uv workspace for standalone trials. Stop if verification or setup fails.

### Compare BackgroundTasks locally

With permission, run this in an empty directory. Use a trusted `python3` with FastAPI and Pydantic 2, and [check the extension](#add-a-worker-to-an-existing-fastapi-app) for v1.1.0, v1.2.0 or v1.3.0. Stop before `init`. Without a matching installation, use the [browser example](https://primitivesystemsdev.github.io/examples/fastapi/).

```sh
gh fastapi-worker compare
```

It calls ASGI directly and deliberately exits temporary processes [after HTTP 202](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/6884c3a3a791dfec690b877f6d0dbb6b59f70b2f/README.md#what-happens-if-the-process-stops-after-fastapi-sends-202). It opens no port and leaves existing queues and servers alone. Expect `2` from the normal callback and `null` when interrupted. The saved job goes from `pending` to `succeeded` with 2 invoices. Another owner gets 404.

### Start an editable app

Review a fresh copy of the [pinned starter](https://github.com/primitivesystemsdev/fastapi-background-worker/tree/53fab26b27c87a469ee08419de9882491ff1a08d). From its root run

```sh
uv run --locked --group demo python -B test_restart.py
```

The app saves a synthetic invoice calculation and exits without reading the response body. Expect `pending`, then `succeeded` with `{"minimumInvoices": 2}` after a separate worker runs. The test removes its temporary queue. Stop here for a trial.

To [keep a queue](https://github.com/primitivesystemsdev/fastapi-background-worker/blob/53fab26b27c87a469ee08419de9882491ff1a08d/README.md#keep-your-own-queue), save the absolute `REPORT_DB` path. If you lose the reply for `march`, restore that setting and run `uv run --locked --group demo python -B demo.py receipt march`. After a calculation edit, a pending receipt needs the original worker and the same queue. The demo assumes a fictional owner. Supply real authentication and approval checks to `create_app` in `app.py` before serving users.

**Only one owner approved work?** A one-job limit can still pick another owner’s request. In this starter, [check one report](https://github.com/primitivesystemsdev/fastapi-background-worker/blob/53fab26b27c87a469ee08419de9882491ff1a08d/README.md#finish-one-approved-report) against the app’s private snapshot. Run the synthetic test in the starter root after reviewing it.

```sh
uv run --locked --group demo python -B test_finish_report.py
```

Both owners use the same ID and invoices. The approved report finishes. The other stays pending. To recover a lost reply, read the receipt and stop. Only use `--work` with separate approval for that exact request and no other worker running.

**Want the worker running before the request?** Only in this starter, [set up an empty demo queue](https://github.com/primitivesystemsdev/fastapi-background-worker/blob/53fab26b27c87a469ee08419de9882491ff1a08d/README.md#start-the-worker-before-the-request) and stop before approval. With permission to process any one approved job in that queue, start one worker from the project root.

```sh
uv run --locked --group demo python -EBS run_worker.py "$REPORT_DB" --max-jobs 1
```

It waits indefinitely, then exits after one job. It can take work for any owner. Wait for `Ready for approved jobs.` before sending one approved request from a second terminal. If the operator wants it to keep taking jobs for every owner, use `--until-stopped` in place of `--max-jobs 1`. Press Ctrl+C to stop after the current job. Wait for it to exit before starting another.

### Use the Full Stack FastAPI Template

Use the synced Python 3.14 environment in `backend/`. Follow [Generate the worker](https://github.com/primitivesystemsdev/examples/blob/796732d5ae55f9867957fbd27b653d523b7d4862/python/first_worker/full-stack-fastapi.md#generate-the-worker) there once. Check the 0.0.4 wheel, review its code and mount the router with `CurrentUser`. Save [check_full_stack.py](https://github.com/primitivesystemsdev/examples/blob/796732d5ae55f9867957fbd27b653d523b7d4862/python/first_worker/check_full_stack.py) beside `app/` and review it. Disable custom startup hooks that contact services before testing.

```sh
uv run --offline --no-sync python -IB check_full_stack.py
```

Expect the approved user to recover `pending`, then `succeeded` with `minimumInvoices` equal to 2. A second user gets 404 both times. The test substitutes synthetic users and removes its temporary SQLite queue. Stop before the optional signed-in trial.

### Add a worker to an existing FastAPI app

If `report_jobs/` exists, keep it with the original queue and skip setup. For a new trial on macOS or Linux, choose one demo. Both save `march`, finish it in another process and remove the temporary queue. Expect `pending`, then `succeeded` with `minimumInvoices` of 2.

**No extension installed?** Review [v1.3.0](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/85f12cf39281877a81163e333a1587f39a518a07/README.md#try-it-without-github-cli). With Git, uv and permission to download and run the project, Python and build dependencies, try this in an empty private directory. Stop after the demo for a trial.

```sh
uvx --isolated --python 3.14 --from 'git+https://github.com/primitivesystemsdev/gh-fastapi-worker@85f12cf39281877a81163e333a1587f39a518a07' primitive-fastapi-worker demo
```

**Already use GitHub CLI?** Use `env -S` and `python3` 3.11 through 3.14 with SQLite. With permission to contact GitHub, check `gh extension list` for `primitivesystemsdev/gh-fastapi-worker`. Match the reviewed tag or first eight commit characters. Keep v1.3.0 (`85f12cf3`), [v1.2.0](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/a719222ab94e42b4eafa2e36e28f0df45882bdf4/README.md#install) (`a719222a`), [v1.1.0](https://github.com/primitivesystemsdev/gh-fastapi-worker/tree/6884c3a3a791dfec690b877f6d0dbb6b59f70b2f) (`6884c3a3`) or [v1.0.0](https://github.com/primitivesystemsdev/gh-fastapi-worker/tree/3760a1cc0f25b96f3b459fc880df4a7f11cd785f) (`3760a1cc`). Leave other sources or versions untouched and skip the extension.

If the extension is absent, use uvx or the wheel below. If the operator wants to install the missing extension, review v1.3.0, get permission and recheck `gh extension list` afterward.

```sh
gh extension install primitivesystemsdev/gh-fastapi-worker --pin v1.3.0
```

For a trial with a verified extension, run `gh fastapi-worker demo` offline and stop.

**Want to keep a worker?** With permission to create files, use the v1.3.0 checkout instructions in the linked README, use the wheel below or run these commands with the verified extension in a fresh private directory outside the app.

```sh
gh fastapi-worker init && gh fastapi-worker check
```

The extension copies and checks the same eight `report_jobs/` files as the 0.0.4 wheel. For a waiting worker with extension v1.2.0 or v1.3.0, run `gh fastapi-worker add-runner && gh fastapi-worker check-runner` with permission before editing. Setup creates no queue and starts nothing. Leave [starting one worker per queue](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/85f12cf39281877a81163e333a1587f39a518a07/README.md#try-it-in-two-terminals) to the operator. It can take approved jobs for every owner. If you already have the files, skip the wheel and run the router tests below.

**Using the wheel?** Review the [source](https://github.com/primitivesystemsdev/examples/tree/7a792edfdb6cb46215153c2c6254fbc4ffa602a6/python) and download the [0.0.4 wheel](https://github.com/primitivesystemsdev/examples/releases/download/python-worker-7a792edf/primitive_fastapi_forecast_demo-0.0.4-py3-none-any.whl) into an empty private directory outside the app. Compare the digest with a trusted copy. With CPython 3.11+ and SQLite you can generate the router from the verified wheel without an install. Use the same interpreter for setup, `init` and `work`. These commands call it `python3`. Use `--help` in place of `report_jobs --app-jobs` to inspect the options first.

```sh
wheel=primitive_fastapi_forecast_demo-0.0.4-py3-none-any.whl
printf '%s  %s\n' 'e206f96f260eebabd980bd18f210cf0a29a7c01328be5a2234241b1a58fc210f' "$wheel" |
  shasum -a 256 -c - &&
  env -u PYTHONHOME PYTHONPATH="./$wheel" python3 -BPS -c 'from first_worker.scaffold import main; main()' report_jobs --app-jobs
```

After setup succeeds, run `python3 -EB -m unittest -v report_jobs.test_jobs` from the same directory if FastAPI, Pydantic 2 and HTTPX are installed. Otherwise, with permission to download dependencies, use an isolated environment.

```sh
uv run --isolated --no-project --with fastapi==0.168.3 --with httpx==0.29.0 \
  python -EB -m unittest -v report_jobs.test_jobs
```

Expect five passing tests. Two synthetic owners use `march` and get different invoice counts. A replacement worker detects the earlier revision and leaves its job pending. No account is needed. Stop here for a trial.

**Already have handlers and approved invoice rows?** Keep your routes. Follow [the starter’s guide](https://github.com/primitivesystemsdev/fastapi-background-worker/blob/faf8fee484daf790b4efff94d941401389cb1d72/README.md#already-have-the-invoices-on-your-server). Keep the generated 0.0.4 `report_jobs/` unchanged. Review [handoff.py](https://github.com/primitivesystemsdev/fastapi-background-worker/blob/faf8fee484daf790b4efff94d941401389cb1d72/handoff.py), which is not in the wheel, and check its SHA-256 (`59c592967229c94d925d936fa2992ad33244dd7b9ed9777a66533d7c9012806a`). With permission, copy it beside `report_jobs/` and use `ReportHandoff`. Keep your authentication and approval checks.

In the app’s synchronous handlers, keep CSRF checks. Load the immutable revision and ordered, approved batch from the authenticated owner’s stored payment request. Finish the app transaction before calling `reports.submit(owner, key, row.revision, row.batch)`. Even `return reports.submit(...)` inside `with db:` runs before the commit. Use a separate private SQLite file for the queue.

To check a lost POST reply, call `reports.receipt(owner, key, row.revision, row.batch)` with the original input and no fresh grant. Stop if the receipt is missing, mismatched or unavailable. A committed payment alone does not prove the request was queued. [test_payment_commit.py](https://github.com/primitivesystemsdev/fastapi-background-worker/blob/faf8fee484daf790b4efff94d941401389cb1d72/test_payment_commit.py) covers a failed commit and a missing queue after commit.

**Need a new route instead?** Agree on the app changes first. Follow [Connect your existing app](https://github.com/primitivesystemsdev/examples/blob/7a792edfdb6cb46215153c2c6254fbc4ffa602a6/python/first_worker/app_jobs/README.md#connect-your-existing-app) to mount `report_jobs`. Get the stable owner ID (integer from 1 through `2**63 - 1` or `uuid.UUID`) from your authentication dependency on every read and submission, never from the body. Check explicit operator approval on the server for the exact owner, request ID, calculation revision and batch. Save the path and approved inputs before POST.

Initialize a private SQLite queue once for a new app, outside the release directory. To resume, keep the original queue. Use the same absolute `REPORT_DB` in both processes. Run one worker at a time.

#### Finish one approved report

Two owners can use `march`. The `work` command takes the oldest pending job for its revision across **all owners**. Even a worker limited to one job can finish someone else’s report. To recover a lost POST reply, read the original receipt as the same owner and stop.

If the operator authorizes processing just that report, use this function in a separate worker with the 0.0.4 files. Use the original absolute database path. Take the owner, ID, revision and batch from the app’s trusted approval record. Pass the batch as a dictionary with the invoices in their original order. Keep this call out of the HTTP handler.

```python
from hashlib import sha256
from report_jobs.jobs import Jobs, encode

def finish_one(database, owner, key, revision, batch):
    jobs = Jobs(database)
    saved = jobs.read(owner, key)
    expected = (key, revision, sha256(encode(batch).encode()).hexdigest())
    if not saved or (saved["id"], saved["revision"], saved["inputSha256"]) != expected:
        raise RuntimeError("Check the original approval and queue.")
    if saved["state"] == "succeeded":
        return
    if saved["state"] != "pending" or jobs.revision != revision:
        raise RuntimeError("Check the original worker revision.")
    if not jobs.work_request(owner, key):
        raise RuntimeError("Read the original receipt before doing more work.")
```

Read the original receipt again to verify the result. On failure, stop. Never switch to `work` to retry that ID. In the source checkout with tests, run this synthetic check from the directory containing `report_jobs/` in your router test environment. Earlier jobs should stay pending.

```sh
python3 -EB -m unittest -v report_jobs.test_jobs.ReportsTest.test_pickup_by_owner_and_request_preserves_fifo
```

**Only work for another revision is pending?** The 0.0.4 worker leaves it pending, exits with status 1 and tells you to use the original release. Other errors also exit 1, so read the message. An empty or finished queue exits 0. The 0.0.3 worker can exit 0 even when work for another revision is pending. Check the original receipt before treating the queue as empty.

To finish that work, keep the queue file. Do not run `init`, edit rows or approve again. [Restore the original reviewed release](https://github.com/primitivesystemsdev/examples/blob/7a792edfdb6cb46215153c2c6254fbc4ffa602a6/python/first_worker/app_jobs/README.md#recover-work-left-by-an-upgrade) and its Python environment in a separate directory. The SHA-256 of its `report_jobs/calculation.py` must match `revision` on the pending receipt. Even a line-ending change alters it. Stop if they differ. Use `work` only with permission to pick up any owner’s pending job for that revision. For a single request, use the function above if the original release supports `work_request`. Otherwise stop. Make the same comparison before upgrading a worker with pending jobs.

### Build an invoice PDF

Review the [report example](https://github.com/primitivesystemsdev/fastapi-background-worker/tree/b1a64107a73fc765e40ccc5d96467e3bb11a7561/pdf_export) and use the full starter checkout at that commit. The wheel, `init` and Copier omit it. With permission to run it and download packages, start from the repository root.

```sh
uv run --locked --group demo --with reportlab==5.2.0 --with pypdf==7.4.2 python -B -m pdf_export.test_restart
```

For a synthetic March payment of 125 cents across two invoices, a fresh app returns `pending`, `awaiting_pdf`, then the identical saved PDF, even if the build reply is lost.

For your own route, authorize the payment on every GET and pass the original snapshot to `report_pdf`. It only reads. On the worker, confirm operator approval for that exact snapshot. After the calculation, call `build_report_pdf` to save the file in the same queue database. If the reply is lost, read the original key before considering another build.

### Run your own function

Review the [source](https://github.com/primitivesystemsdev/examples/tree/fd7519f4472d08dab4a202c5c0379cceda1b114b/python) and download the [calculation wheel](https://github.com/primitivesystemsdev/examples/releases/download/python-worker-fd7519f4/primitive_fastapi_forecast_demo-0.0.1-py3-none-any.whl) into a fresh directory.

```sh
wheel=primitive_fastapi_forecast_demo-0.0.1-py3-none-any.whl
printf '%s  %s\n' 'ea6a5ef5d027f4a378414700f2dc27fd57f5f04f857e4c5c7fbed4de572c2592' "$wheel" |
  shasum -a 256 -c - &&
  env -u PYTHONPATH -u PYTHONHOME uvx --isolated --from "./$wheel" primitive-forecast-init my-worker --calculation
```

In the new `my-worker` project, read “Use a different calculation” in the README. Put one reviewed `INPUT` and a pure `calculate(batch)` in `first_worker/model.py`. Return a dictionary of 1–24 named integer totals. Keep `calculation.sqlite` private.

With permission, follow the README’s API setup and handoff in that directory. Run the commands from `my-worker`. The `primitive-forecast` CLI runs the stock demo. Save the ready `/calculations/{revision}` path. Submit once, only after the developer approves that batch and function. Check the receipt before pickup. For installed packages use the README’s `.venv` command. Verify `succeeded` and the expected totals at the saved path after restart. Stop the API and skip the forecast steps.

### Try one batch without HTTP

On macOS or Linux, use Bash or Zsh, `curl` and `shasum`. Keep the same Python interpreter across terminals. With permission, download and verify the ZIP in a private directory.

```sh
python3 -ISB -c 'import sqlite3, sys; sys.exit(sys.version_info < (3, 11))' &&
  batch=$(mktemp -d "$HOME/first-python-batch.XXXXXX") &&
  cd "$batch" && pwd &&
  curl -q --proto '=https' -fL -o first-python-batch.zip 'https://github.com/primitivesystemsdev/examples/releases/download/python-batch-0e1ad15e/first-python-batch.zip' &&
  printf '%s  %s\n' 'cb04fa31bd7037adbb9f428e6e82195ad35a80854304b832aead75340e2ae076' first-python-batch.zip | shasum -a 256 -c - &&
  python3 -ISB -m zipfile -l first-python-batch.zip
```

Stop on error or any name outside `first-python-batch/` or containing `..`. In the same shell, extract once.

```sh
python3 -ISB -m zipfile -e first-python-batch.zip . &&
  cd first-python-batch && pwd
```

Read the README and Python files before running them. Stop on unexpected files or names shadowing standard modules. Keep the sample timesheet or edit only `first_worker/model.py` for a pure, standard-library calculation. Keep a reviewed copy. Prepare once.

```sh
revision=$(python3 -EBS run_batch.py prepare) &&
  echo "$revision" &&
  python3 -EBS run_batch.py status "$revision"
```

Require `ready`. Save the folder and revision before approval. **Show the developer the input, function and revision. Stop for explicit approval.** In a new shell, return to that folder and set `revision` to the saved value. Run this once after approval, then check the receipt even if the reply was lost.

```sh
python3 -EBS run_batch.py approve "$revision"
```

#### Recover a batch reply

Wait for earlier commands to exit. In the original folder with `calculation.sqlite`, run `python3 -EBS -m first_worker receipt`. Never repeat setup or approval to recover. Require the saved revision. If only the `prepare` output was lost and approval was never attempted, save the reported revision and confirm `ready` with `status`.

Set `revision` to the saved value. Changes to `model.py` or `local.py` block new approvals and calculations. Other files are not checked. Restore the reviewed source before pickup.

- For `pending` or `succeeded`, run `python3 -EBS run_batch.py status "$revision"`. This can pick up an already saved answer. If still `pending` and approval is verified, run `python3 -EBS run_batch.py work "$revision"` once.
- For `unconfirmed` with verified approval and unchanged files, run `python3 -EBS -m first_worker receipt --recover "$revision"` to link an existing acceptance. Follow the returned state.
- On an error, mismatch, uncertain approval or any other state, stop for review.

Recheck `status` in a fresh process. Expect `succeeded` and, for the sample, `duplicates` 1, `minutes` 75 and `totalCents` 13500. Use one worker. Interrupted work can repeat before the answer is saved. Keep one batch per private folder. Stop here. The ZIP has no FastAPI app.

### Run the stock forecast

Review the [source](https://github.com/primitivesystemsdev/examples/tree/db3a27deae01b0d5a84c44f75953ffe00c5deb88/python). Download [the wheel](https://github.com/primitivesystemsdev/examples/releases/download/python-worker-db3a27de/primitive_fastapi_forecast_demo-0.0.0-py3-none-any.whl) into a fresh directory. From there, check it against this trusted guide. For a PDF, put `--with-pdf` before `my-worker`.

```sh
wheel=primitive_fastapi_forecast_demo-0.0.0-py3-none-any.whl
printf '%s  %s\n' 'c4546ccfcb13d163fe56141fc0017ef5c3bf761082884775e7db217ca7f622fe' "$wheel" |
  shasum -a 256 -c - &&
  env -u PYTHONPATH -u PYTHONHOME uvx --isolated --from "./$wheel" primitive-forecast-init my-worker
```

After setup succeeds, open `my-worker` in both terminals. Keep `first-worker.sqlite` private. It holds both local grants. For Python without a server, follow “Run the worker without HTTP” in the generated README and stop here. Use a fresh project for each path.

For FastAPI, install once in the new project. Use `.venv/bin/python` throughout this walkthrough, even if the generator suggests `uv run`.

```sh
uv venv .venv &&
  uv pip install --python .venv/bin/python --only-binary :all: -r pyproject.toml
```

With permission to start the local API, run this in terminal 1. For the [BackgroundTasks test](#test-backgroundtasks), use that section’s server command instead.

```sh
.venv/bin/python -E -m first_worker serve
```

In terminal 2, wait for startup and check the stock.

```sh
.venv/bin/python -E -m first_worker status
```

Require `ready` with 300 units. Save the GET path and its last segment, the revision, **before approval**. For a worker that starts first, follow [Wait for one approval](#wait-for-one-approval) instead. Otherwise run the next command once, only with the developer’s approval for this calculation.

```sh
.venv/bin/python -E -m first_worker approve-local
```

Expect HTTP 202 with the same path in `Location`. For a lost or uncertain reply, switch to [recovery](#recover-without-a-second-request). Wait for `Retry-After` (five seconds), then repeat `status`. For manual pickup, require HTTP 200 with `pending`. Stop the API with Ctrl+C and run this in terminal 2.

```sh
.venv/bin/python -E -m first_worker work
```

Restart `serve` in terminal 1. Check `status` after the last retry interval. Require `succeeded` at the saved path with 49,415 stockouts and 1,319,085 units of unmet demand. Stop the demo server.

## Wait for one approval

After saving the ready revision, leave the API running without `--background-tasks`. In terminal 2, run

```sh
.venv/bin/python -E -m first_worker work --wait-for-approval 60
```

Only after the developer approves, run `.venv/bin/python -E -m first_worker approve-local` once in a third terminal in the project. Check the 202 path. If the reply is lost, follow [recovery](#recover-without-a-second-request). Worker exit 3 means pickup timed out. Check status before starting another worker. Never approve twice to restart pickup. Verify the same result as above.

## Save an optional PDF

For the original stock example with `--with-pdf`, wait for success and the worker to exit. The build can finish pending work if you run it early. Stop the API. With permission to install the PDF dependencies and write a file, run `uv run --script forecast_pdf.py build`, then `python3 forecast_pdf.py save`. Compare the SHA-256 values. If the build response was lost, try `save` first. For `shop.py`, follow the generated README and pass the saved revision to both commands.

## Wait from a script

With the API and a worker running, honor the last `Retry-After`, then run

```sh
.venv/bin/python -E -m first_worker status --wait 60
```

This only sends GETs. Exit 0 prints the result JSON. Exit 3 means the deadline passed. Exit 1 needs review. Never put approval in the polling script.

## Recover without a second request

Stop the API and worker. Return to the **original** FastAPI project. Substitute its original interpreter for `.venv/bin/python` if different. Never replace files or approve again to recover a reply.

Check `.venv/bin/python -E -m first_worker --help`. If `receipt` is missing, restart the API, use the original `status` command and stop for review on `unconfirmed`. Otherwise run

```sh
.venv/bin/python -E -m first_worker receipt
```

This reads the saved state without refreshing it. Require the revision saved before approval. Stop if it differs, approval is uncertain or any command fails.

- For `succeeded`, stop pickup. Restart the API and use `status` to read the result.
- For `pending`, skip recovery. With the worker stopped, run `.venv/bin/python -E -m first_worker work` once, then restart the API and check `status`.
- Only for `unconfirmed` with verified approval and unchanged files, replace `REVISION` with that exact revision and run `.venv/bin/python -E -m first_worker receipt --recover REVISION`. This links an existing acceptance. Exit 0 can mean it was already linked. Follow the returned state above. If recovery fails, stop.
- For `ready` after an uncertain approval or any other state, stop and review.

## Test BackgroundTasks

In a fresh project with the same environment setup, run `.venv/bin/python -E -m first_worker serve --background-tasks` instead of plain `serve` and approve once as above. Wait at least five seconds, then run `status` or `status --wait`. Expect success after the callback completes without running `work` yourself. Stop the server when done.

The callback runs in the API process. An abrupt stop can lose it, and restarting the API won't resume it. If it is still pending after the callback stopped, run `work` to finish the saved request. Ctrl+C may wait for the callback, so it doesn't test a crash. Keep sustained CPU work out of the API process.

## Resume with the original calculation

The first setup records the exact contents of `first_worker/local.py` and, if present, `first_worker/model.py`. Keep other imports and packages stable. If pickup stops after an edit, restore the original files and restart the processes. Check the same revision with `status`. Finish it with `work` only if pending. Finished results stay readable.

Older projects may have no saved calculation version. Use their original reviewed setup to finish pending work. If you cannot confirm it, leave the request pending. If Python reports a stale cache, restart in a clean copy of the same project without `__pycache__`. Keep the same private database.

## Change the calculation

This test changes the stock forecast. For a different input or result, [run your own function](#run-your-own-function).

Before starting the API in a new project, open `first_worker/local.py`. Use `-B` when trying a known input to avoid writing a Python cache between edits.

```sh
.venv/bin/python -E -B -c '
from first_worker.local import calculate
print(calculate(300))'
```

Expect 100,000 trials, 49,415 stockouts and 1,319,085 units of unmet demand. Change `seed * 21` to `seed * 20` inside `calculate` to lower the daily maximum by one. Run it again. Require 31,002 stockouts and 645,685 units of unmet demand. Repeat the stop and restart test with this project. Check the saved result against that second answer.

## Adapt it to the app

For per-request inputs, [use the authenticated router](#add-a-worker-to-an-existing-fastapi-app). The stock example validates three forecast-specific integers. Read `forecasts.py` and `forecast_routes.py` before adapting it to a different input or result. Agree on the changes before editing the app. Keep its database, auth and review process. Replace both demo grants with an owner check on every read and approval for the exact request. Save the request before returning 202 and decide who runs the worker.

Two workers can repeat a calculation, so keep external effects out. No hosted run is needed. Report what ran, the files changed and what remains untested.

## Reproduce the earlier Git project

Only to reproduce the [older sample](https://github.com/primitivesystemsdev/examples/tree/835102e4cc923c1a227e8373bdd17cffe2340f5c/python), substitute this for the wheel setup. It requires Git and lacks `receipt`.

```sh
uvx --isolated --from 'git+https://github.com/primitivesystemsdev/examples.git@835102e4cc923c1a227e8373bdd17cffe2340f5c#subdirectory=python' primitive-forecast-init my-worker
```
