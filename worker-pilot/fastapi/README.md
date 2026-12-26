# What survives a FastAPI restart after HTTP 202?

A client can read `202 Accepted` and still lose the work. FastAPI’s [BackgroundTasks](https://fastapi.tiangolo.com/tutorial/background-tasks/) runs a callback [inside the app process](https://starlette.dev/background/). An abrupt stop can interrupt it.

[Move the stop point in the replay](https://primitivesystemsdev.github.io/examples/fastapi/), or run the same two apps locally. Both forecast how often demand exceeds a stock of 300. Only one saves the request in SQLite before replying.

Did the caller lose the 202 itself? [Try recovering just their invoice match](#recover-one-invoice-match-after-a-lost-202) while someone else has the same report ID.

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

## Recover one invoice match after a lost 202

Two owners approved reports named `march` with the same 125-cent payment and invoices for 50 and 75 cents. Owner 2 queued first. FastAPI sent both replies, but owner 1 never received theirs. [Try the replay](https://primitivesystemsdev.github.io/examples/fastapi/#lost-202). Pick **Take the next job**, then **Pick owner 1**. Each choice starts from the same two pending reports.

For the real FastAPI test on macOS or Linux, [review the v1.4.0 example](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/94150d4a4f01ca657d730815aee2ab5c4fa81ddc/README.md#recover-one-report-after-a-lost-202). In an empty private directory with Git and uv, run the following. Setup may download Python, the pinned project and dependencies.

```sh
uvx --isolated --python 3.14 --from "git+https://github.com/primitivesystemsdev/gh-fastapi-worker@94150d4a4f01ca657d730815aee2ab5c4fa81ddc" --with fastapi==0.168.3 primitive-fastapi-worker recover
```

Already using GitHub CLI? Check `gh extension list` for `primitivesystemsdev/gh-fastapi-worker` v1.4.0 (`94150d4a`) and confirm `gh fastapi-worker --help` lists `recover`. With FastAPI and Pydantic 2 on a trusted `python3` (3.11–3.14 with SQLite), run `gh fastapi-worker recover`. For any other source or version, leave it in place and use the pinned uvx command.

The trial approves two synthetic requests. It calls FastAPI over ASGI, discards owner 1’s reply and exits the submitting process before any worker runs. It needs no account, credentials or listening port. It never loads your app. The command takes no queue or owner arguments and removes its temporary SQLite queue on exit. Expect these fields.

```json
{
  "id": "march",
  "lostStatus": 202,
  "owner": 1,
  "before": "pending",
  "after": "succeeded",
  "minimumInvoices": 2,
  "otherOwner": 2,
  "otherBefore": "pending",
  "otherAfter": "pending"
}
```

The worker checks the original owner, ID, calculation revision and input digest before calling `work_request(1, "march")`. A fresh FastAPI process reads both receipts. Owner 1 gets a match with two invoices, without a second POST. Owner 2 must still be pending. A queue-wide worker limited to one job would have finished owner 2 first.

**For a real lost reply**, use the [starter’s read-only receipt check](https://github.com/primitivesystemsdev/fastapi-background-worker/blob/53fab26b27c87a469ee08419de9882491ff1a08d/README.md#finish-one-approved-report) with your app’s authenticated owner and original approved snapshot. Stop after checking. Read a completed result through the original authenticated GET. Picking up a pending job requires a separate decision by the operator, the matching calculation and no other worker running.

## Compare BackgroundTasks with a saved request

How few invoices explain a 125-cent payment when the invoices are 50 and 75 cents? Choose one way to compare two FastAPI routes on macOS or Linux. Neither opens a port.

**With Git and uv**, [review the invoice example](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/94150d4a4f01ca657d730815aee2ab5c4fa81ddc/README.md#what-happens-if-the-process-stops-after-fastapi-sends-202) and run this in an empty private directory. uvx can download the pinned project, Python and dependencies into an isolated environment. No GitHub CLI extension is needed.

```sh
uvx --isolated --python 3.14 --from "git+https://github.com/primitivesystemsdev/gh-fastapi-worker@94150d4a4f01ca657d730815aee2ab5c4fa81ddc" --with fastapi==0.168.3 primitive-fastapi-worker compare
```

**With GitHub CLI**, check `gh extension list` first. For `compare`, use `primitivesystemsdev/gh-fastapi-worker` v1.4.0 (`94150d4a`), v1.3.0 (`85f12cf3`), v1.2.0 (`a719222a`) or v1.1.0 (`6884c3a3`). Leave other versions and sources in place and use uvx above. If the extension is absent and you want to keep it, [review the install steps](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/94150d4a4f01ca657d730815aee2ab5c4fa81ddc/README.md#install).

With FastAPI and Pydantic 2 available to a trusted `python3` (3.11–3.14 with SQLite) on PATH, run

```sh
gh fastapi-worker compare
```

If you need the packages, uv can supply them for one run of the installed extension. Setup may download Python and dependencies.

```sh
uv run --isolated --no-project --python 3.13 --with fastapi==0.168.3 -- gh fastapi-worker compare
```

The command calls FastAPI directly through ASGI. After confirming that the app sent a complete 202 response, it deliberately stops its own temporary processes in the two interrupted cases. It uses a fresh queue and synthetic data.

| Case | What a separate process finds |
|---|---|
| Callback runs normally | `2` invoices |
| Process stops after 202, before the callback calculates | `null` |
| Request is saved before 202, then the process exits | `pending`, then `succeeded` with `minimumInvoices` of 2 |

Only one owner submitted a report in this comparison. A different owner gets 404. The trial removes its temporary queue on success. For the stock forecast over a real socket, use the Uvicorn tests on this page.

If you need the request to survive a restart, [try the editable FastAPI starter](https://github.com/primitivesystemsdev/fastapi-background-worker/blob/53fab26b27c87a469ee08419de9882491ff1a08d/README.md#try-a-restart) or [keep your existing invoice handlers](https://github.com/primitivesystemsdev/fastapi-background-worker/blob/53fab26b27c87a469ee08419de9882491ff1a08d/README.md#already-have-the-invoices-on-your-server). Both need one persistent disk. For a short callback you can afford to lose, keep `BackgroundTasks`.

## Keep a worker waiting for requests

With extension v1.2.0, v1.3.0 or v1.4.0 you can copy the worker along with the router. For a new project, run these in an empty private directory before editing the files.

```sh
gh fastapi-worker init &&
gh fastapi-worker check &&
gh fastapi-worker add-runner &&
gh fastapi-worker check-runner
```

The last two commands add and verify `run_worker.py`. Setup starts nothing. Stop on any error and leave existing starters as they are.

The operator chooses when to run it. Use one worker per private queue on persistent local disk. It can take approved jobs from every owner in that queue. With `--max-jobs 1` it can wait indefinitely for new work.

[Try it in two terminals](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/94150d4a4f01ca657d730815aee2ab5c4fa81ddc/README.md#try-it-in-two-terminals).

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
- No queue or persistent disk yet? [Try a hosted export on Primitive](https://primitivesystems.dev/try) or [check it from Python](../../python/README.md#verify-a-free-hosted-export-from-python). The worker saves a CSV, crashes and retries. Check for one write and 200 synthetic rows. This is a separate sample. Your FastAPI app and invoice data stay local.

## Build the replay offline

The browser models three stop points and the two-owner invoice queue. It runs no Python and sends no requests. From the repository root with Node.js installed, check the replay against the expected `recover` fields, including owner 2’s unchanged state. The tests also show who finishes if the worker simply takes the next job.

```sh
node --test worker-pilot/fastapi/restart.test.mjs
```

Build one file in a fresh directory and open the printed path.

```sh
out=$(mktemp -d) &&
node worker-pilot/fastapi/build.mjs > "$out/index.html" &&
printf '%s\n' "$out/index.html"
```
