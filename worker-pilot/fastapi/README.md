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
- For a repeatable calculation on one persistent disk, save the request first and arrange for a worker to pick it up. This demo uses a manual command.
- If you need automatic pickup, retries or multiple machines, check what your existing queue supports.

## Build the replay offline

The browser replay models three stop points without running Python or sending requests. From the repository root with Node.js installed, write it to a fresh directory and open the printed path.

```sh
out=$(mktemp -d) &&
node worker-pilot/fastapi/build.mjs > "$out/index.html" &&
printf '%s\n' "$out/index.html"
```
