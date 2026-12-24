# Run your own Python calculation after FastAPI stops

A timesheet contains three entries. One is a duplicate. The example
in `first_worker/model.py` totals the two unique entries. It rounds each
charge to the nearest cent and rejects conflicting entries with the same ID.
The expected result is 75 minutes, 13,500 cents and one duplicate.

## Set up the API

Create a fresh private project with `primitive-forecast-init my-worker --calculation`
if you haven't already. Use Python 3.11+ with SQLite. Before starting
the server, review `first_worker/model.py` inside the new project.
The request carries no batch or code. Keep the example unchanged for the
first run. The worker imports the module only after approval.

In terminal A, from the project directory, install the API dependencies
with uv and start the loopback server. Setup can download packages.

```sh
uv venv .venv &&
  uv pip install --python .venv/bin/python --only-binary :all: -r pyproject.toml &&
  .venv/bin/python -E -m first_worker serve
```

## Hand off one approved batch

In terminal B, in that same directory, run this command.

```sh
python3 -EBS -m first_worker status
```

Expect `ready`. Save the full `/calculations/{revision}` path and its
revision. Only if you approve the exact input and calculation, run once.

```sh
python3 -EBS -m first_worker approve-local
```

Expect HTTP 202 with that path in `Location`. Stop terminal A's server
with Ctrl+C. Even if the approval reply was lost, check the receipt in B.

```sh
python3 -EBS -m first_worker receipt
```

Match the revision first. For `pending`, run the worker below. For
`succeeded`, skip pickup. Stop for other states or a different revision.

```sh
python3 -EBS -m first_worker work
```

In terminal A restart `.venv/bin/python -E -m first_worker serve`. In B,
at least five seconds after approval, check the original path and result.

```sh
python3 -EBS -m first_worker status &&
  python3 -EBS -m first_worker status --wait 5
```

Expect the original revision, `succeeded` and then the saved totals.

```json
{"duplicates": 1, "minutes": 75, "totalCents": 13500}
```

If the receipt says `unconfirmed`, stop the API and worker. Only after
verifying approval for that revision, run
`python3 -EBS -m first_worker receipt --recover REVISION` with the saved
revision. This links an existing local acceptance. Follow the returned
state. Never approve again to recover a lost response.

## Use a different calculation

Create another project with `primitive-forecast-init next-worker --calculation`.
Before starting the API, replace its `first_worker/model.py` with your
batch and pure function. For example, count events in a synthetic log.

```python
INPUT = ("timeout", "ok", "timeout")


def calculate(events):
    return {"errors": events.count("timeout"), "successes": events.count("ok")}
```

Repeat the handoff for the new revision. Expect two errors and one success.
Return a dictionary of 1 to 24 named integer totals. Names start with an
ASCII letter and use up to 32 ASCII letters, digits or underscores.
Values must be strictly between −2⁵³ and 2⁵³.

If your function imports a package, pin it in the generated `pyproject.toml`
before setup. For example, add `"pydantic==2.14.4"` to `dependencies`.
Keep the reviewed `.venv` unchanged after approval. The revision check
excludes dependencies. For a matching `pending` receipt, replace the pickup
command above with this one. The `-S` flag hides installed packages.

```sh
.venv/bin/python -EB -m first_worker work
```

If pickup fails, check the receipt before trying again. Never approve the
same batch twice.

Use trusted code, one writer, one worker and one batch per directory. Keep
`calculation.sqlite` private. It contains both read and approval grants.
The worker checks `first_worker/model.py` and `first_worker/local.py` before
and after calculation. Keep your helpers and immutable input in the model
file. Restore original files and restart if pending work refuses pickup.
Keep each project for replay. Invalid totals or an exception leave the
request pending. A crash may repeat computation. Avoid external side
effects and never take Python code, paths or function names from a request.
