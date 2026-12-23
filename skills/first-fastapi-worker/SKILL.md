---
name: first-fastapi-worker
description: Choose between inline work, BackgroundTasks and a separate worker for a Python calculation in a FastAPI app. Save an approved request in SQLite, finish it after the API stops or restarts, wait for the result without submitting twice and optionally save a PDF.
---

# Finish a FastAPI calculation after the server stops

Choose where the work runs first.

- Keep it inline if it fits the request. Stop here.
- Consider `BackgroundTasks` if the work is short and repeatable and someone can finish it after a crash. Choose [Test BackgroundTasks](#test-backgroundtasks) when you reach the server step below.
- Use a separate worker if the work is long, uses sustained CPU or must finish after the API stops. If the app already has a worker that meets the deadline, reuse it. Otherwise try the local sample below.

The sample worker is a Python process on the same machine as FastAPI.

## Run the sample

Use Python 3.11+, uv and Git. [Review the pinned source](https://github.com/primitivesystemsdev/examples/tree/835102e4cc923c1a227e8373bdd17cffe2340f5c/python) and check that the developer wants to download it and install the dependencies. The commit pins the example source only. Start in a private directory outside the app and any uv workspace. Use a new name if `my-worker` exists. Run each step separately and stop if it fails. If the developer wants a PDF, insert `--with-pdf` before `my-worker` in the first command. The first build installs ReportLab separately.

```sh
uvx --isolated --from 'git+https://github.com/primitivesystemsdev/examples.git@835102e4cc923c1a227e8373bdd17cffe2340f5c#subdirectory=python' primitive-forecast-init my-worker
cd my-worker
```

If the app only needs a Python function, skip FastAPI. Follow “Run the worker without HTTP” in the generated `README.md`. Save the revision before asking for approval. With approval, run the worker after the caller exits, then read the result using that revision. Stop here. Use a fresh directory to try the HTTP example because both paths use the same SQLite file.

For FastAPI, confirm the developer wants to start a local server. To use the separate worker, run the following command in the first terminal. For the [BackgroundTasks test](#test-backgroundtasks), use the command in that section instead.

```sh
uv run python -m first_worker serve
```

Keep `first-worker.sqlite` private because it holds both demo grants.

For a worker that starts before approval, use [Wait for one approval](#wait-for-one-approval) below instead of the manual pickup. Otherwise, in a second terminal in `my-worker`, run `status` and expect `ready` with 300 units. Run `approve-local` only when the developer approves this synthetic calculation.

```sh
uv run python -m first_worker status
uv run python -m first_worker approve-local
```

Expect HTTP 202 and note the `Location`. Wait at least five seconds. Run `status` at the same path. A GET can return HTTP 200 while the body still says `pending`. Check the state. Stop the API with Ctrl+C, then run the worker.

```sh
uv run python -m first_worker work
```

Start `serve` again in the first terminal. Wait for the API to start and honor the last `Retry-After` before running `status` in the second. Require `succeeded` at the original path with 49,415 stockouts and 1,319,085 units of unmet demand. Stop the demo server when done. If the result differs, investigate before sending another request.

## Wait for one approval

Keep the API running without `--background-tasks`. In a second terminal in `my-worker`, check that `uv run python -m first_worker status` says `ready` for 300 units. Start one worker.

```sh
uv run python -m first_worker work --wait-for-approval 60
```

Show the stock count to the developer. Only with approval, run `uv run python -m first_worker approve-local` in a third terminal in the project. Keep the 202 status path. The worker can finish after the API stops. Exit 3 means the wait expired. Check status before deciding whether to start a worker again. Never approve twice to restart pickup.

After the worker exits, restart the API if needed. Honor `Retry-After` and require `succeeded` at the same path with 49,415 stockouts and 1,319,085 units of unmet demand. Stop the demo server when done.

## Save an optional PDF

For the original stock example with `--with-pdf`, wait for success and the worker to exit. The build can finish pending work if you run it early. Stop the API. With permission to install the PDF dependencies and write a file, run `uv run --script forecast_pdf.py build`, then `python3 forecast_pdf.py save`. Compare the SHA-256 values. If the build response was lost, try `save` first. For `shop.py`, follow the generated README and pass the saved revision to both commands.

## Wait from a script

Plain `status` checks once. If a worker is already picking up the approved job, leave the API running, wait for the last `Retry-After` interval to pass and run this from the project.

```sh
uv run python -m first_worker status --wait 60
```

It sends a GET immediately and uses the server’s delay for later checks. It never schedules or runs work. Keep `approve-local` out of the script.

- Exit 0 prints just the result JSON to stdout. Check the same two numbers.
- Exit 3 means there was no final answer in the polling window. Check again without approving another job.
- Exit 1 means the API was unreachable or the response needs attention. Check `status` before continuing.

## Recover without a second request

- If the API stopped, the request stays in SQLite. `work` runs without the API. Restart `serve` before using `status`. Restarting rotates the read grant, so start any interrupted `--wait` again.
- If the worker stopped before saving, the request stays `pending`. Run `work` again. It starts from the beginning.
- If the approval reply was lost, check `status` before approving again. Stop and review if it says `unconfirmed`.

`status` never runs the calculation, even with `--wait`. `work` finishes a pending request or returns its saved result. SQLite holds the state and the developer starts the worker. This sample has no automatic restart.

## Test BackgroundTasks

In a fresh project, run `uv run python -m first_worker serve --background-tasks` instead of plain `serve` and approve once as above. Wait at least five seconds, then run `status` or `status --wait`. Expect success after the callback completes without running `work` yourself. Stop the server when done.

The callback runs in the API process. An abrupt stop can lose it, and restarting the API won't resume it. If it is still pending after the callback stopped, run `work` to finish the saved request. Ctrl+C may wait for the callback, so it doesn't test a crash. Keep sustained CPU work out of the API process.

## Resume with the original calculation

The first setup records the exact contents of `first_worker/local.py` and, if present, `first_worker/model.py`. Keep other imports and packages stable. If pickup stops after an edit, restore the original files and restart the processes. Check the same revision with `status`. Finish it with `work` only if pending. Finished results stay readable.

Older projects may have no saved calculation version. Use their original reviewed setup to finish pending work. If you cannot confirm it, leave the request pending. If Python reports a stale cache, restart in a clean copy of the same project without `__pycache__`. Keep the same private database.

## Change the calculation

Before starting the API in a new project, open `first_worker/local.py`. Use `-B` when trying a known input to avoid writing a Python cache between edits.

```sh
uv run python -B -c '
from first_worker.local import calculate
print(calculate(300))'
```

Expect 100,000 trials, 49,415 stockouts and 1,319,085 units of unmet demand. Change `seed * 21` to `seed * 20` inside `calculate` to lower the daily maximum by one. Run it again. Require 31,002 stockouts and 645,685 units of unmet demand. Repeat the stop and restart test with this project. Check the saved result against that second answer.

## Adapt it to the app

The example validates three integer fields for this forecast. It is specific to that calculation. Read `forecasts.py` and `forecast_routes.py` before adapting it to a different input or result. Agree on the changes before editing the app. Keep its database, auth and review process. Replace both demo grants with an owner check on every read and approval for the exact request. Save the request before returning 202 and decide who runs the worker.

Two workers can repeat a calculation, so keep external effects out. No hosted run is needed. Report what ran, the files changed and what remains untested.
