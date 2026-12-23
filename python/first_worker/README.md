# Start a FastAPI job and pick it up after the server stops

A shop has 300 units in stock. How often would it run out over 100,000 simulated months? Accept the request, stop FastAPI **before any worker starts**, then run the calculation and retrieve the result at the original status URL.

This runs on one machine with Python 3.11+ and SQLite. Only installation needs internet access. No account, hosted job or queue service is needed.

Already have this repository? Start at terminal 1. For a small checkout, run these commands first.

```sh
git clone --depth 1 --filter=blob:none --sparse https://github.com/primitivesystemsdev/examples.git forecast-demo
cd forecast-demo
git sparse-checkout set python jobs
```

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

## Can FastAPI BackgroundTasks pick up the job?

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
