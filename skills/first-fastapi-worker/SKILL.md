---
name: first-fastapi-worker
description: Add a first long-running Python calculation to a FastAPI app or test whether BackgroundTasks is enough. Save a request in SQLite and finish it after the API stops.
---

# Finish a FastAPI calculation after the server stops

Keep a calculation inline if it fits the request. If the app already has a worker that meets the deadline, reuse it. For a long calculation that must finish after the server stops, try this local sample. It runs a Python process on the same machine as FastAPI.

## Run the sample

Use Python 3.11+, uv and Git. [Review the pinned source](https://github.com/primitivesystemsdev/examples/tree/e8174130ed67786c3062d71510b5d6e0795ed7e9/python) and check that the developer wants to download it, install the dependencies and start a local server. The commit pins the example source only. Start in a private directory outside the app and any uv workspace. Use a new name if `my-worker` exists. Run each step separately and stop if it fails.

```sh
uvx --isolated --from 'git+https://github.com/primitivesystemsdev/examples.git@e8174130ed67786c3062d71510b5d6e0795ed7e9#subdirectory=python' primitive-forecast-init my-worker
cd my-worker
uv run python -m first_worker serve
```

Keep `first-worker.sqlite` private because it holds both demo grants.

In a second terminal in `my-worker`, run `status` and expect `ready` with 300 units. Run `approve-local` only when the developer approves this synthetic calculation.

```sh
uv run python -m first_worker status
uv run python -m first_worker approve-local
```

Expect HTTP 202 and note the `Location`. Wait at least five seconds. Run `status` at the same path. A GET can return HTTP 200 while the body still says `pending`. Check the state. Stop the API with Ctrl+C, then run the worker.

```sh
uv run python -m first_worker work
```

Start `serve` again in the first terminal. Wait for the API to start and honor the last `Retry-After` before running `status` in the second. Require `succeeded` at the original path with 49,415 stockouts and 1,319,085 units of unmet demand. Stop the demo server when done. If the result differs, investigate before sending another request.

## Recover without a second request

- **API stopped:** the request stays in SQLite. `work` runs without the API. Restart `serve` before using `status`.
- **Worker stopped before saving:** the request stays `pending`. Run `work` again. It starts from the beginning.
- **Approval reply lost:** check `status` before approving again. Stop and review if it says `unconfirmed`.

`status` never runs the calculation. `work` finishes a pending request or returns its saved result. SQLite holds the state and the developer starts the worker. This sample has no automatic restart.

## Test BackgroundTasks

If the developer wants to compare the response callback, create a fresh project with another name. Run `uv run python -m first_worker serve --background-tasks` and approve once as above. Wait at least five seconds before checking `status`. Expect `succeeded` after the callback completes without running `work` yourself. Stop the server when done.

This can be enough for a short, repeatable calculation if someone can run `work` after a crash. An abrupt stop can lose the callback, and restarting the API won't resume it. Ctrl+C may wait for the callback, so it doesn't test a crash. Keep sustained CPU work out of the API process.

## Change the calculation

Before starting the API in a new project, open `first_worker/local.py`. Run the calculation with a known input.

```sh
uv run python -c 'from first_worker.local import calculate; print(calculate(300))'
```

Expect 100,000 trials, 49,415 stockouts and 1,319,085 units of unmet demand. Change `seed * 21` to `seed * 20` inside `calculate` to lower the daily maximum by one. Run it again. Require 31,002 stockouts and 645,685 units of unmet demand. Repeat the stop and restart test with this project. Check the saved result against that second answer.

## Adapt it to the app

The example validates three integer fields for this forecast. It is specific to that calculation. Read `forecasts.py` and `forecast_routes.py` before adapting it to a different input or result. Agree on the changes before editing the app. Keep its database, auth and review process. Replace both demo grants with an owner check on every read and approval for the exact request. Save the request before returning 202 and decide who runs the worker.

Two workers can repeat a calculation, so keep external effects out. No hosted run is needed. Report what ran, the files changed and what remains untested.
