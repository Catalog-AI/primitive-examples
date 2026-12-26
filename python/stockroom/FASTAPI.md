# Run this weekly forecast after FastAPI stops

Nothing is queued yet. Keep this folder private. Review the weekly counts,
settings and calculation in `first_worker/model.py` before approval. The
server reads local input, never code or counts from an HTTP request.

This is a one-shop demonstration. Keep it on one private computer without
port forwarding. The SQLite file holds local access grants. For a real app
replace both grants with your own authentication and approval checks.

## Save one request

In terminal A, use Python 3.11+ with FastAPI 0.168.3 and Uvicorn 0.58.0.
If needed, set up a new virtual environment in this folder. Installing
the packages requires network access.

```sh
python3 -m venv .venv &&
  . .venv/bin/activate &&
  python3 -m pip install fastapi==0.168.3 uvicorn==0.58.0
```

Start the loopback server in A. Use this same environment at restart.

```sh
python3 -EB -m first_worker serve
```

In terminal B in this same folder, run `python3 -EBS -m first_worker status`.
Keep the revision and the `/calculations/{revision}` path. Only for `ready`
and an input and calculation you approve, run this once.

```sh
python3 -EBS -m first_worker approve-local
```

Expect HTTP 202. Stop A with Ctrl+C. If you missed the reply, use the
same receipt below. Never repeat approval to recover a lost reply.

## Finish or resume

In B, run `python3 -EBS -m first_worker receipt`. Stop on a different
revision or an unexpected state. For `pending`, with no worker running,
run `python3 -EBS -m first_worker work`. Skip work for `succeeded`.

For `unconfirmed`, stop both processes. Only after independently confirming
approval, replace `SAVED_REVISION` with the original revision in this command.

```sh
python3 -EBS -m first_worker receipt --recover SAVED_REVISION
```

If recovery fails, stop. Otherwise follow the returned state above.

Restart A, then run `python3 -EBS -m first_worker status --wait 5` in B.
The ten-week synthetic sample gives `p90` 484. Divide `meanHundredths` by
100 to read the mean. Keep the original code and database together.
Use a fresh folder for a different input.
