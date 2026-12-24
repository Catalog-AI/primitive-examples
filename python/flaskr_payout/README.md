# Give a Flaskr author a report they can reopen

A contributor has two invoices for 50 and 75 cents. How many could explain
a 125-cent payment? An operator approves that calculation in the Flask CLI.
The author can close the page and come back after another process finds
the answer. This local exercise uses synthetic amounts. It never pays anyone.

Use a disposable copy of [Flaskr from the Flask 3.1.3 tutorial](https://github.com/pallets/flask/tree/22d924701a6ae2e4cd01e9a15bbaf3946094af65/examples/tutorial)
with its tests working, CPython 3.11+ and SQLite. The tutorial already has
users, an application factory and a CLI. Keep the [worker](../first_worker/app_jobs/)
inside `flaskr/` so the [tutorial's build](https://github.com/pallets/flask/blob/22d924701a6ae2e4cd01e9a15bbaf3946094af65/examples/tutorial/pyproject.toml)
includes it in the wheel. No FastAPI installation, service account or
listening port is needed.

## Try it with Flaskr's fixtures

Start in the Primitive examples checkout. In Bash or Zsh, replace the
tutorial path with the directory containing `flaskr/` and `tests/`.
Stop if a destination already exists.

```sh
src="$PWD/python"
cd /path/to/flask/examples/tutorial &&
  test -d flaskr && test -d tests &&
  test ! -e flaskr/payout.py && test ! -e tests/test_payout.py &&
  mkdir flaskr/report_jobs &&
  cp "$src/LICENSE" "$src"/first_worker/app_jobs/{__init__.py,__main__.py,jobs.py,calculation.py} flaskr/report_jobs/ &&
  cp "$src/flaskr_payout/payout.py" flaskr/ &&
  cp "$src/flaskr_payout/check_payout.py" tests/test_payout.py
```

In `flaskr/__init__.py`, add these lines inside `create_app` just before
`return app`. The existing `db` module supplies the author lookup.

```python
    from . import payout
    payout.init_app(app, db.get_db)
```

In the tutorial directory, use its test environment to run the check.

```sh
python -B -m pytest -q tests/test_payout.py
```

The test uses Flaskr's test users and a temporary queue. It checks a
declined request, a pending receipt, a separate worker and the final
`{"minimumInvoices": 2}`. The other author gets 404. Repeating the
command leaves no second job. The web route only reads. Flaskr determines
the author from `g.user`, never a parameter.

If you [build and install Flaskr](https://flask.palletsprojects.com/en/stable/tutorial/deploy/),
activate the virtual environment you installed it in. Check the worker
from outside the checkout.
This prints usage without opening a database.

```sh
python -IB -m flaskr.report_jobs --help
```

## Use the CLI with a local demo author

Keep the tutorial private. Use a disposable tutorial database with a test
author named `alice`. Keep the queue and user database together on one
persistent disk outside the code. If you reset the tutorial database,
start with a fresh queue too. Flaskr can reuse numeric author IDs.

Review [the calculation](../first_worker/app_jobs/calculation.py) and
[the approval command](payout.py). Use the app's Python environment.
Installing Flaskr can change the instance directory. To resume an
existing report, set `DATABASE` and `PAYOUT_DB` in the new instance's
`config.py` to the original pair of absolute paths before starting the app.

Check which queue the app uses. Stop if the command fails or the path
doesn’t match the intended database.

```sh
queue=$(python -EB -c 'from flaskr import create_app; print(create_app().config["PAYOUT_DB"])') &&
  printf '%s\n' "$queue"
```

Only for a new queue, initialize it once.

```sh
python -EB -m flaskr.report_jobs init "$queue"
```

Run `python -m flask --app flaskr queue-payout alice`. Compare the
author ID, request ID, amounts and calculation digest with the work you
intend to authorize. Decline unless they match. If the reply is lost,
check `/my-payout` as that author before trying again. There is one demo
report per author.

Stop Flask if it's running. In the same directory and shell, run
`python -EB -m flaskr.report_jobs work "$queue"` once. After reopening the app,
the author can read the result at `/my-payout`. Run only one worker.
A crash can repeat the calculation, so keep it free of side effects.
