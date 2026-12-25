# What survives a FastAPI restart after HTTP 202?

A client can read `202 Accepted` and still lose the work. FastAPI’s [BackgroundTasks](https://fastapi.tiangolo.com/tutorial/background-tasks/) runs a callback [inside the app process](https://starlette.dev/background/). An abrupt stop can interrupt it.

[Move the stop point in the replay](https://primitivesystemsdev.github.io/examples/fastapi/), or run the same two apps locally. Both forecast how often demand exceeds a stock of 300. Only one saves the request in SQLite before replying.

## Run it without cloning

Use macOS or Linux with [uv](https://docs.astral.sh/uv/guides/scripts/). We tested uv 0.11.21 with Python 3.14.

1. Open [background_stop.py](../../python/background_stop.py) on GitHub. Choose **Raw**, read the script and save it as `background_stop.py` in a new, private directory.
2. In that directory, run the command below. Setup can download Python, our demo wheel and the FastAPI and Uvicorn dependencies. The script pins the wheel by URL and SHA-256. The test starts two local apps in turn on private Unix sockets and deliberately stops one of its own Uvicorn processes per case.

```sh
uv run --no-build --python 3.14 --script background_stop.py
```

The first app returns 404 after the stop. The second still has a pending request. Allow two five-second waits before you see the final line.

```text
Only the saved request survived the stop. A separate worker finished it.
```

## Compare BackgroundTasks with a saved request

How few invoices explain a payment of 125 cents when the invoices are 50 and 75 cents? Try the same input through two FastAPI routes with GitHub CLI on macOS or Linux. Neither route opens a port.

Check `gh extension list` first. For `primitivesystemsdev/gh-fastapi-worker` v1.2.0 (`a719222a`) or v1.1.0 (`6884c3a3`), skip installation. v1.0.0 still runs `demo`, `init` and `check`. Leave it and any other version or source in place and [use the single-file test](#run-it-without-cloning). For a new install, [review the extension](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/a719222ab94e42b4eafa2e36e28f0df45882bdf4/README.md#install).

```sh
gh extension install primitivesystemsdev/gh-fastapi-worker --pin v1.2.0
```

With FastAPI and Pydantic 2 installed for a trusted `python3` on PATH, run the comparison.

```sh
gh fastapi-worker compare
```

Use Python 3.11 through 3.14 with SQLite. If you need the packages, uv can supply an isolated environment for one run. Setup may download Python and dependencies.

```sh
uv run --isolated --no-project --python 3.13 --with fastapi==0.168.3 -- gh fastapi-worker compare
```

The command calls FastAPI directly through ASGI. After confirming that the app sent a complete 202 response, it deliberately stops its own temporary processes in the two interrupted cases. It uses a fresh queue and synthetic data.

| Case | What a separate process finds |
|---|---|
| Callback runs normally | `2` invoices |
| Process stops after 202, before the callback calculates | `null` |
| Request is saved before 202, then the process exits | `pending`, then `succeeded` with `minimumInvoices` of 2 |

A different owner who asks for the saved job gets a 404. The extension's README explains [what happens after the 202](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/a719222ab94e42b4eafa2e36e28f0df45882bdf4/README.md#what-happens-if-the-process-stops-after-fastapi-sends-202).

For the stock forecast over a real socket, use the Uvicorn tests on this page.

Keep a short callback if losing the work is acceptable. To decide with a coding agent, [preview the BackgroundTasks skill](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/a719222ab94e42b4eafa2e36e28f0df45882bdf4/README.md#ask-a-coding-agent-about-backgroundtasks). To keep a job across restarts, [try the FastAPI router with SQLite](../../python/first_worker/README.md#add-a-worker-to-an-existing-fastapi-app).

## Keep a worker waiting for requests

In v1.2.0 you can copy the worker along with the router. For a new project, run these in an empty private directory before editing the files.

```sh
gh fastapi-worker init &&
gh fastapi-worker check &&
gh fastapi-worker add-runner &&
gh fastapi-worker check-runner
```

The last two commands add and verify `run_worker.py`. Setup starts nothing. Stop on any error and leave existing starters as they are.

The operator chooses when to run it. Use one worker per private queue on persistent local disk. It can take approved jobs from every owner in that queue. With `--max-jobs 1` it can wait indefinitely for new work.

[Try it in two terminals](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/a719222ab94e42b4eafa2e36e28f0df45882bdf4/README.md#try-it-in-two-terminals).

## Run the abrupt-stop test

From a checkout of this repository on macOS or Linux, use uv and CPython 3.14. Setup downloads packages to a new environment. The [test](../../python/background_stop.py) uses temporary directories and private Unix sockets. It starts its own Uvicorn processes and deliberately kills one child per case. No account, API key or hosted worker is involved.

```sh
trial=$(mktemp -d "$HOME/fastapi-test.XXXXXXXX") &&
uv venv --python 3.14 "$trial/env" &&
uv pip install --python "$trial/env/bin/python" --only-binary :all: fastapi==0.168.3 uvicorn==0.58.0 &&
"$trial/env/bin/python" -EB python/background_stop.py
```

The client reads a complete 202. The test waits until the callback reaches the calculation, stops the process there, restarts the app and reads the original URL. It runs the two cases separately. Expect two five-second waits for the saved request.

| App | First GET after restart | Can another process finish it? |
|---|---|---|
| Callback that saves only the answer | 404, no saved result | No record of the request |
| `first_worker serve --background-tasks` | 200, `pending` | Yes, from the same SQLite file |

The 404 is how this example reports a missing result. Restarting alone starts no work. With FastAPI stopped, the test runs `python -m first_worker work` once. After another restart the same URL returns `succeeded`, with 49,415 stockouts and a total shortfall of 1,319,085 units in 100,000 trials. The client sent just one POST per case.

We also tried stopping each app **after** it saved its answer, and sending a single interrupt **before** letting the callback finish. Both apps kept their answers in those separate tests on macOS. [Uvicorn can wait for background tasks during graceful shutdown](https://uvicorn.dev/server-behavior/#graceful-process-shutdown). A forced stop or a shutdown timeout can cut that wait short.

## Recover your own local forecast

Follow the [FastAPI example](../../python/first_worker/README.md#can-fastapi-backgroundtasks-pick-up-the-job) to approve one forecast. After a restart, check the original status URL first. A saved receipt can still say `pending` when the answer is already on disk.

If the status endpoint still reports `pending` and no callback or worker is running, use the original code and database. From `python/` in the checkout, run the worker once.

```sh
.venv/bin/python -m first_worker work
```

With the API running again, observe the retry interval and read the same request.

```sh
.venv/bin/python -m first_worker status
```

Keep the old request. Approving again is unnecessary. A new worker starts an interrupted calculation from the beginning. Here the calculation is pure and repeatable. Protect any external effect, such as sending an email or charging a card, against duplicate attempts.

## Pick the simplest option

- If the caller can wait, keep the calculation in the request.
- For a short task you can afford to lose, use a callback.
- For a repeatable calculation on one persistent disk, save the request first and arrange for a worker to pick it up. The forecast demo uses a manual command. For pickup while a process stays open, [add the foreground worker](#keep-a-worker-waiting-for-requests).
- If you need automatic retries or multiple machines, check what your existing queue supports.

## Build the replay offline

The browser replay models three stop points without running Python or sending requests. From the repository root with Node.js installed, write it to a fresh directory and open the printed path.

```sh
out=$(mktemp -d) &&
node worker-pilot/fastapi/build.mjs > "$out/index.html" &&
printf '%s\n' "$out/index.html"
```
