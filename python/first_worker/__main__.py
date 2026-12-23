"""Run a loopback FastAPI app, approve one forecast, or pick it up locally."""

import argparse
import json
import secrets
import socket
import sqlite3
from contextlib import closing
from http.client import HTTPConnection, HTTPException
from pathlib import Path

from forecasts import connect, refresh
from inventory_api import Stopped

from . import local

DATABASE = Path("first-worker.sqlite")
HOST = "127.0.0.1"


def serve(*, background=False):
    import uvicorn

    from .app import create_app

    if not DATABASE.exists():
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
        uvicorn.Server(config).run(sockets=[listener])


def work_approved():
    """Resume the same local request even if the API has stopped."""
    job = local.LocalJob(DATABASE)
    with closing(connect(DATABASE)) as db:
        session = db.execute("SELECT revision FROM demo_session").fetchone()
        if session is None:
            raise SystemExit("Run 'serve' in this directory first.")
        revision = session["revision"]
        # Use the same shop and receipt checks as GET. A background callback
        # might already have finished before the terminal worker starts.
        forecast = refresh(db, job, 1, revision)
        if forecast["state"] == "pending":
            local.work(DATABASE, revision)
            forecast = refresh(db, job, 1, revision)
        if forecast["state"] != "succeeded":
            raise SystemExit(
                f"Forecast is {forecast['state']}. Check status before retrying."
            )
        return forecast["result"]


def request(action):
    with closing(connect(DATABASE)) as db:
        session = db.execute("SELECT * FROM demo_session").fetchone()
    path = "/forecasts/" + session["revision"]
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


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("action", choices=("serve", "approve-local", "work", "status"))
    parser.add_argument(
        "--background-tasks",
        action="store_true",
        help="With serve, try local pickup after sending HTTP 202.",
    )
    args = parser.parse_args()
    action = args.action
    if args.background_tasks and action != "serve":
        parser.error("--background-tasks requires serve")
    if action == "serve":
        serve(background=args.background_tasks)
    elif not DATABASE.is_file():
        raise SystemExit("Run 'serve' in this directory first.")
    elif action == "work":
        try:
            print(json.dumps(work_approved()))
        except (sqlite3.Error, Stopped):
            raise SystemExit("Check the local database and current forecast.") from None
    else:
        try:
            request(action)
        except (OSError, HTTPException):
            raise SystemExit(
                "Start the API again and check status before retrying."
            ) from None


if __name__ == "__main__":
    main()
