---
name: first-fastapi-worker
description: Choose between inline work, BackgroundTasks and a separate worker for a Python calculation in a FastAPI app. Run your own pure Python function or a stock forecast after the API stops. Recover an approved job from SQLite without submitting twice. Optionally save the forecast as a PDF.
---

# Finish a FastAPI calculation after the server stops

Choose where the work runs first.

- Keep it inline if it fits the request. Stop here.
- Consider `BackgroundTasks` if the work is short and repeatable and someone can finish it after a crash. Choose [Test BackgroundTasks](#test-backgroundtasks) when you reach the server step below.
- Use a separate worker if the work is long, uses sustained CPU or must finish after the API stops. If the app already has a worker that meets the deadline, reuse it. Otherwise try the local sample below.

The sample worker is a Python process on the same machine as FastAPI.

## Run the sample

For an existing request, [recover in the original project](#recover-without-a-second-request). For a new one, choose [your own function](#run-your-own-function) if one batch returns named integer totals. Choose [the stock sample](#run-the-stock-forecast) for a forecast, PDF, standalone run or BackgroundTasks test.

On macOS or Linux use Python 3.11+, SQLite, uv, `shasum` and Bash or Zsh. Confirm permission to download, install dependencies and create a private project outside the app and any uv workspace. Stop if verification or setup fails.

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

The example validates three integer fields for this forecast. It is specific to that calculation. Read `forecasts.py` and `forecast_routes.py` before adapting it to a different input or result. Agree on the changes before editing the app. Keep its database, auth and review process. Replace both demo grants with an owner check on every read and approval for the exact request. Save the request before returning 202 and decide who runs the worker.

Two workers can repeat a calculation, so keep external effects out. No hosted run is needed. Report what ran, the files changed and what remains untested.

## Reproduce the earlier Git project

Only to reproduce the [older sample](https://github.com/primitivesystemsdev/examples/tree/835102e4cc923c1a227e8373bdd17cffe2340f5c/python), substitute this for the wheel setup. It requires Git and lacks `receipt`.

```sh
uvx --isolated --from 'git+https://github.com/primitivesystemsdev/examples.git@835102e4cc923c1a227e8373bdd17cffe2340f5c#subdirectory=python' primitive-forecast-init my-worker
```
