# Keep a Ludic report after the server stops

[Ludic's progress bar](https://github.com/getludic/ludic/blob/974230f2b3e887dadbcbae621d0a1cbcd4b550d2/examples/progress_bar.py)
counts four sales batches in memory. At $10 per unit those batches give four
invoices of $80, $60, $40 and $80. How few could explain a $140 payment?

Here the start button saves one approved calculation to local SQLite. The
web process can exit before the worker starts. The page shows **Pending**
until the answer is saved. A small calculation like this can usually run
inline. Use the separate process when the request must survive a restart.

## Try the restart without a server

Use CPython 3.14 with SQLite, Git, Bash or Zsh and `shasum`. In a fresh
private folder, put [report.py](report.py), [check.py](check.py) and the
[0.0.4 worker wheel](https://github.com/primitivesystemsdev/examples/releases/download/python-worker-7a792edf/primitive_fastapi_forecast_demo-0.0.4-py3-none-any.whl).
Review the [worker source](https://github.com/primitivesystemsdev/examples/tree/7a792edfdb6cb46215153c2c6254fbc4ffa602a6/python/first_worker/app_jobs).
Run setup once. The dependency install uses the network. Stop on errors.

```sh
python3.14 -m venv .venv
. .venv/bin/activate
python -m pip install 'ludic[starlette] @ git+https://github.com/getludic/ludic.git@974230f2b3e887dadbcbae621d0a1cbcd4b550d2' \
  starlette==1.11.2 httpx==0.29.0 uvicorn==0.58.0

wheel=primitive_fastapi_forecast_demo-0.0.4-py3-none-any.whl
printf '%s  %s\n' 'e206f96f260eebabd980bd18f210cf0a29a7c01328be5a2234241b1a58fc210f' "$wheel" |
  shasum -a 256 -c - &&
  env -u PYTHONHOME PYTHONPATH="./$wheel" python -BPS -c 'from first_worker.scaffold import main; main()' report_jobs --app-jobs
```

```sh
python -EB check.py
```

Expect `Recovered after restart. Minimum invoices: 2`. The check discards
the POST reply and checks that an old tab cannot start work in a different
queue. It reopens the original queue, runs the worker and reads the answer.
It uses temporary files and in-process HTTP requests. No account, port,
FastAPI install or hosted run is needed.

## Try the page locally

One user, synthetic data only. Anyone with access to the page can start
and read this report. Use a new dedicated queue on one local disk. Keep
the same absolute path and run one worker at a time.

```sh
export REPORT_DB="$PWD/settlement.sqlite"
python -EBS -m report_jobs init "$REPORT_DB"
python -EB -m uvicorn report:app --host 127.0.0.1 --port 8000
```

Open `http://127.0.0.1:8000/` and choose **Start report**. If the reply
is lost, reopen `/`. Both `GET /` and `GET /job` only check the receipt.
If it is pending, stop the server with Ctrl+C. In the same terminal run

```sh
python -EBS -m report_jobs work "$REPORT_DB"
python -EB -m uvicorn report:app --host 127.0.0.1 --port 8000
```

Keep the original `REPORT_DB` and skip `init` on restart. Reopen `/` to see
the result. Old forms, refresh links and automatic polls stop when the server
changes. If you see **Server changed**, check the original queue path before
reopening `/`. Repeated clicks during one server session use the same key.
A worker interruption can repeat this pure calculation.

The form works without JavaScript. For automatic updates, place a reviewed
local copy of htmx 2 at `htmx.min.js` beside `report.py` before starting
the app. The pending fragment polls every two seconds. Replacing that
fragment with the result stops polling.
