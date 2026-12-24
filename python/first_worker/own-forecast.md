# Run your own forecast and recover a lost reply

A shop has 300 units. You have a table of monthly demand estimates. Replace the simulation with a weighted count and check that the restarted API serves the answer you previewed. This small fixture makes the arithmetic easy to verify before you bring a slower function.

Use Python 3.11+ with SQLite, `shasum`, uv and Bash or Zsh on macOS or Linux. No account or hosted job is involved. Already approved a forecast? Keep its original project intact and [check the recovery instructions for your version](https://github.com/primitivesystemsdev/examples/releases/tag/python-worker-db3a27de).

## Check a known answer before approval

[Generate a new project from the verified wheel](README.md#start-from-one-verified-wheel). Open `my-worker` before starting the API. If it already has a database, use a fresh project.

Create `first_worker/model.py` with this synthetic demand table. Each pair gives monthly demand and the number of months with that demand.

```python
def forecast(stock):
    months = [(240, 50_000), (300, 20_000), (340, 25_000), (500, 5_000)]
    return {
        "trials": sum(count for demand, count in months),
        "stockouts": sum(count for demand, count in months if demand > stock),
        "totalShortfall": sum(max(0, demand - stock) * count for demand, count in months),
    }
```

In `first_worker/local.py`, replace only the existing `calculate` function. Adding the file alone leaves the original calculation in use.

```python
def calculate(stock):
    from .model import forecast

    return forecast(stock)
```

Check the same function the worker calls. No database is created.

```sh
python3 -EBS -c '
from first_worker.local import calculate
from forecasts import _validated_output
print(_validated_output(calculate(300), 300))'
```

Expect 100,000 trials, 30,000 stockouts and 2,000,000 units of shortfall. Demand of exactly 300 uses up the stock without a shortfall. The two groups above 300 miss 40 × 25,000 and 200 × 5,000 units. Stop if the preview differs.

## Finish the request after the client exits

With permission to install the API dependencies and start the local server, run these commands in terminal A from `my-worker`. Keep the SQLite file private. It contains both demo grants.

```sh
uv venv .venv &&
  uv pip install --python .venv/bin/python --only-binary :all: -r pyproject.toml &&
  .venv/bin/python -E -m first_worker serve
```

1. In terminal B in the same directory, run `.venv/bin/python -E -m first_worker status`. Require `ready` and 300 units. Save the GET path and its last segment, the revision.
2. Only with approval for this calculation, run `.venv/bin/python -E -m first_worker approve-local >/dev/null` once. The redirect discards the client’s output. It leaves the server’s receipt alone. Stop A with Ctrl+C.
3. In a fresh terminal in the same directory, run `python3 -EBS -m first_worker receipt`. It reads the saved state without contacting the API. Match the saved revision and expect `pending`.
4. Only for that pending request, run `python3 -EBS -m first_worker work` once. Restart just the `serve` command in A. At least five seconds after approval, repeat `status` at the original path. Check `succeeded` and all three values against the preview. Stop the server.

Never approve again to recover a reply. Stop on errors, uncertain approval or a different revision.

- For `succeeded`, skip pickup and read the result after restart.
- Only for `unconfirmed` with verified approval and unchanged files, [link an existing acceptance](PROJECT.md#recover-a-missing-local-receipt) with `python3 -EBS -m first_worker receipt --recover REVISION`. Substitute the saved revision. Exit 0 can mean it was already linked. Follow the returned state.
- For any other unexpected state, stop and review.

Use only trusted, repeatable functions that fit the [stock forecast contract](PROJECT.md#change-the-simulation). The first setup records a digest of both source files. Keep them and the environment unchanged while work is pending. Use another fresh project for the next model.
