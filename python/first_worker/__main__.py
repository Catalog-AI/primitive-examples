"""Run the local forecast demo. Use receipt to inspect a saved revision offline."""

import argparse
import json
import secrets
import signal
import socket
import sqlite3
import sys
import time
from contextlib import closing
from http.client import HTTPConnection, HTTPException
from pathlib import Path

from forecasts import _bound, _validated_output, connect, current, refresh
from inventory_api import Stopped, _identifier, require

from . import CALCULATION, local

DATABASE = Path("calculation.sqlite" if CALCULATION else "first-worker.sqlite")
PREFIX = "/calculations/" if CALCULATION else "/forecasts/"
LABEL = "Calculation" if CALCULATION else "Forecast"
HOST = "127.0.0.1"


def serve(*, background=False):
    import uvicorn

    from .app import create_app

    if not DATABASE.exists():
        if CALCULATION and not Path(__file__).with_name("model.py").is_file():
            raise SystemExit("Restore first_worker/model.py before starting the project.")
        local.init(DATABASE)

    # Anyone who can read the demo file has both grants. Rotate them on restart.
    read = secrets.token_urlsafe()
    approve = secrets.token_urlsafe()
    with socket.socket() as listener:
        listener.bind((HOST, 0))
        listener.listen()
        port = listener.getsockname()[1]
        with closing(connect(DATABASE)) as db:
            # Pin the initial stock revision. Restarting only rotates local grants.
            db.execute(
                "CREATE TABLE IF NOT EXISTS demo_session AS "
                "SELECT revision, NULL AS port, NULL AS reader, NULL AS approver "
                "FROM stock WHERE item=1"
            )
            db.execute(
                "UPDATE demo_session SET port=?, reader=?, approver=?",
                (port, read, approve),
            )
            approved_revision = db.execute(
                "SELECT revision FROM demo_session"
            ).fetchone()[0]

        app = create_app(
            DATABASE, approved_revision, read, approve, background=background
        )
        config = uvicorn.Config(app, ws="none", access_log=False, proxy_headers=False)
        print(
            "Local simulation. Run 'status' in this directory from a second terminal.",
            flush=True,
        )
        try:
            uvicorn.Server(config).run(sockets=[listener])
        except KeyboardInterrupt:
            # Ctrl+C is the documented handoff to the separate worker.
            return


def _wait_for_approval(db, revision, deadline):
    """Watch one local revision. Only the caller can approve it."""
    print(
        "Waiting for local approval. Press Ctrl+C to stop.", file=sys.stderr, flush=True
    )
    # Approval records intent and the receipt in separate transactions.
    # We started at ready, so an unconfirmed state can be in flight.
    while time.monotonic() < deadline:
        state = current(db, 1, revision)["state"]
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            break
        if state not in ("ready", "unconfirmed"):
            return
        time.sleep(min(0.5, remaining))
    print(
        "Approval wait expired. This worker started nothing. Check status.",
        file=sys.stderr,
    )
    raise SystemExit(3)


def local_receipt(recover=None):
    """Read the local revision. Link an existing acceptance only on explicit request."""
    mode = "ro" if recover is None else "rw"
    uri = f"{DATABASE.resolve().as_uri()}?mode={mode}"
    with closing(sqlite3.connect(uri, uri=True, isolation_level=None)) as db:
        db.row_factory = sqlite3.Row
        db.execute("BEGIN" if recover is None else "BEGIN IMMEDIATE")
        stock = db.execute(
            "SELECT revision FROM stock WHERE owner=1 AND item=1"
        ).fetchone()
        require(stock is not None)
        revision = stock["revision"]
        row = _bound(db, local.LocalJob(DATABASE), 1, revision)
        # When a server was started, it pinned one revision for this shop.
        if db.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='demo_session'"
        ).fetchone():
            pinned = db.execute("SELECT revision FROM demo_session")
            require([r[0] for r in pinned] == [revision])

        if recover is not None:
            require(recover == revision and row["sent"] is not None)
            local.check_calculation(db)
            require(db.execute("SELECT count(*) FROM demo_source").fetchone()[0] == 1)
            jobs = db.execute(
                "SELECT run, stock, answer FROM demo WHERE key=?", (row["request_key"],)
            ).fetchall()
            require(len(jobs) == 1)
            job = jobs[0]
            require(job["stock"] == row["units"] and _identifier(job["run"], "run"))
            if row["run"] is None:
                # Link two existing records. Never adopt a stray result.
                require(row["terminal"] is None and row["answer"] is None)
                require(job["answer"] is None)
                db.execute(
                    "UPDATE forecasts SET run=? WHERE revision=? AND run IS NULL",
                    (job["run"], revision),
                )
            else:
                require(row["run"] == job["run"])

        state = current(db, 1, revision)["state"]
        db.commit()
        return {"revision": revision, "state": state}


def work_approved(*, wait_for_approval=None):
    """Resume the same local request even if the API has stopped."""
    job = local.LocalJob(DATABASE)
    with closing(connect(DATABASE)) as db:
        if wait_for_approval is not None:
            deadline = time.monotonic() + wait_for_approval
            # Avoid the default five-second lock wait during a short watch.
            db.execute("PRAGMA busy_timeout = 100")
        session = db.execute("SELECT revision FROM demo_session").fetchone()
        if session is None:
            raise SystemExit("Run 'serve' in this directory first.")
        revision = session["revision"]
        # Use the same shop and receipt checks as GET. A background callback
        # might already have finished before the terminal worker starts.
        observe = CALCULATION.status if CALCULATION else refresh
        forecast = observe(db, job, 1, revision)
        if wait_for_approval is not None and forecast["state"] == "ready":
            _wait_for_approval(db, revision, deadline)
            forecast = observe(db, job, 1, revision)
        if forecast["state"] == "pending":
            if CALCULATION:
                CALCULATION.work(db, job, revision)
            else:
                local.work(DATABASE, revision)
            forecast = observe(db, job, 1, revision)
        if forecast["state"] != "succeeded":
            raise SystemExit(
                f"{LABEL} is {forecast['state']}. Check status before retrying."
            )
        return forecast["result"]


def request(action):
    with closing(connect(DATABASE)) as db:
        if action == "approve-local":
            local.check_calculation(db)
        session = db.execute("SELECT * FROM demo_session").fetchone()
    path = PREFIX + session["revision"]
    headers = {"Authorization": "Bearer " + session["reader"]}
    method = "GET"
    if action == "approve-local":
        method = "POST"
        headers["X-Approve"] = session["approver"]
    with closing(HTTPConnection(HOST, session["port"], timeout=5)) as client:
        client.request(method, path, headers=headers)
        response = client.getresponse()
        print(method, path, "->", response.status)
        for name in ("Location", "Retry-After"):
            if value := response.getheader(name):
                print(f"{name}: {value}")
        print(response.read().decode())
        if response.status not in (200, 202):
            raise SystemExit(1)


def wait_for_result(seconds):
    """Repeat the status GET until a final state or the deadline. Never submit."""
    deadline = time.monotonic() + seconds
    with closing(connect(DATABASE)) as db:
        # Leave the approval grant in the database. This path can only read.
        session = db.execute(
            "SELECT revision, port, reader, units FROM demo_session "
            "JOIN forecasts USING (revision) WHERE port IS NOT NULL AND owner=1 AND item=1"
        ).fetchone()
    if session is None:
        raise SystemExit("Run 'serve' in this directory first.")
    path = PREFIX + session["revision"]
    headers = {"Authorization": "Bearer " + session["reader"]}
    while (left := deadline - time.monotonic()) > 0:
        try:
            with closing(
                HTTPConnection(HOST, session["port"], timeout=min(5, left))
            ) as client:
                client.request("GET", path, headers=headers)
                response = client.getresponse()
                body = response.read(4097)
        except TimeoutError:
            if time.monotonic() < deadline:
                raise
            break
        if time.monotonic() >= deadline:
            break
        if response.status != 200:
            raise SystemExit(f"Status is HTTP {response.status}. Stopped waiting.")
        try:
            if len(body) > 4096:
                raise ValueError
            forecast = json.loads(body)
            if CALCULATION:
                require(forecast["revision"] == session["revision"])
            else:
                stock = forecast["stock"]
                if type(stock) is not int or stock != session["units"]:
                    raise ValueError
            state = forecast["state"]
            if state == "succeeded":
                validate = CALCULATION.validate if CALCULATION else _validated_output
                print(validate(forecast["result"], session["units"]))
                return
            if state == "pending":
                # A pending reply without a whole-second delay is not usable.
                raw = response.getheader("Retry-After", "")
                if not raw.isascii() or not raw.isdecimal():
                    raise ValueError
                delay = max(1, int(raw))
        except (KeyError, TypeError, ValueError, Stopped):
            raise SystemExit("Status reply was not valid. Stopped waiting.") from None
        if state != "pending":
            known = ("ready", "unconfirmed", "failed", "cancelled", "timed_out")
            label = state if state in known else "in an unknown state"
            raise SystemExit(f"{LABEL} is {label}. This command submitted nothing.")
        if delay >= deadline - time.monotonic():
            break
        print(f"pending, next check in {delay}s", file=sys.stderr, flush=True)
        time.sleep(delay)
    print(
        f"No final state within {seconds}s. Any accepted job is unchanged.",
        file=sys.stderr,
    )
    raise SystemExit(3)


def _stop_worker(signum, frame):
    raise SystemExit(128 + signum)


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument(
        "action", choices=("serve", "approve-local", "work", "status", "receipt")
    )
    parser.add_argument(
        "--recover",
        action="append",
        metavar="REVISION",
        help="With receipt, link a matching local acceptance. Never submit or run.",
    )
    parser.add_argument(
        "--background-tasks",
        action="store_true",
        help="With serve, try local pickup after sending HTTP 202.",
    )
    parser.add_argument(
        "--wait",
        type=int,
        nargs="?",
        const=60,
        metavar="SECONDS",
        help="With status, check until a final state (default: 60 seconds). Print "
        "only the result. Exit 0 on success, 3 at the deadline, 1 on other stops.",
    )
    parser.add_argument(
        "--wait-for-approval",
        type=int,
        metavar="SECONDS",
        help="With work, wait 1 to 3600 seconds for one local approval. "
        "Never submit. Exit 3 if the wait expires.",
    )
    args = parser.parse_args()
    action = args.action
    if args.recover and (action != "receipt" or len(args.recover) != 1):
        parser.error("use receipt --recover with one revision")
    if args.background_tasks and CALCULATION:
        parser.error("Use a separate worker for a custom calculation.")
    if args.background_tasks and action != "serve":
        parser.error("--background-tasks requires serve")
    if args.wait is not None and (action != "status" or not 1 <= args.wait <= 3600):
        parser.error("--wait requires status and 1 to 3600 seconds")
    if args.wait_for_approval is not None and (
        action != "work" or not 1 <= args.wait_for_approval <= 3600
    ):
        parser.error("--wait-for-approval requires work and 1 to 3600 seconds")
    if action == "serve":
        try:
            serve(background=args.background_tasks)
        except local.CalculationChanged as error:
            raise SystemExit(str(error)) from None
    elif action == "receipt":
        try:
            print(json.dumps(local_receipt(args.recover[0] if args.recover else None)))
        except local.CalculationChanged as error:
            raise SystemExit(str(error)) from None
        except (OSError, sqlite3.Error, Stopped, ValueError):
            raise SystemExit(
                "Check the original project, current revision and saved local approval."
            ) from None
    elif not DATABASE.is_file():
        raise SystemExit("Run 'serve' in this directory first.")
    elif action == "work":
        if args.wait_for_approval:
            previous = signal.signal(signal.SIGTERM, _stop_worker)
        try:
            print(json.dumps(work_approved(wait_for_approval=args.wait_for_approval)))
        except KeyboardInterrupt:
            raise SystemExit(130) from None
        except local.CalculationChanged as error:
            raise SystemExit(str(error)) from None
        except (sqlite3.Error, Stopped) as error:
            if CALCULATION and isinstance(error.__cause__, ImportError):
                raise SystemExit(
                    "Could not import the calculation or a dependency. Check the original "
                    "model and receipt. For installed packages, use the reviewed environment "
                    "with .venv/bin/python -EB -m first_worker work."
                ) from None
            if CALCULATION:
                raise SystemExit(
                    "No verified result. Check the receipt, model and named integer totals."
                ) from None
            raise SystemExit("Check the local database and current forecast.") from None
        finally:
            if args.wait_for_approval:
                signal.signal(signal.SIGTERM, previous)
    elif args.wait is not None:
        try:
            wait_for_result(args.wait)
        except KeyboardInterrupt:
            raise SystemExit(130) from None
        except (OSError, HTTPException, sqlite3.Error):
            raise SystemExit(
                "Could not read status. Check that the API is running."
            ) from None
    else:
        try:
            request(action)
        except local.CalculationChanged as error:
            raise SystemExit(str(error)) from None
        except (OSError, HTTPException):
            raise SystemExit(
                "Start the API again and check status before retrying."
            ) from None


if __name__ == "__main__":
    main()
