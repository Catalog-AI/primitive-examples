"""Queue an export in Flask and process one stock revision from the CLI."""

import csv
import io
from contextlib import closing

import click
from flask import Blueprint, Response, url_for

from forecasts import MissingForecast, connect, current, initialize, refresh, start
from inventory_api import Stopped


def initialize_exports(database):
    """Run once when setting up the application database."""
    with closing(connect(database)) as db:
        initialize(db)
        db.execute("""
            CREATE TABLE IF NOT EXISTS flask_exports (
                revision TEXT PRIMARY KEY, owner INTEGER NOT NULL
            )
        """)


def _state(data):
    # The inventory app calls a revision "ready" before it has a run.
    return "queued" if data["state"] == "ready" else data["state"]


def _notice(data):
    state = _state(data)
    if state in ("queued", "pending"):
        return {"state": state}, 202, {"Retry-After": "5"}
    return {"state": state}, 200 if state == "succeeded" else 409, {}


def forecast_exports(database, *, reader, approver, still_approved, make_client):
    """The host authenticates HTTP requests. Only the CLI creates a Jobs client."""
    bp = Blueprint("exports", __name__, url_prefix="/exports")

    @bp.after_request
    def private(response):
        response.headers["Cache-Control"] = "private, no-store"
        return response

    @bp.errorhandler(MissingForecast)
    def missing(error):
        return {"error": "Export not found"}, 404

    @bp.post("/<revision>")
    def enqueue(revision):
        owner = approver(revision)
        with closing(connect(database)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            data = current(db, owner, revision)
            db.execute(
                """INSERT INTO flask_exports (revision, owner) VALUES (?, ?)
                   ON CONFLICT(revision) DO NOTHING""",
                (revision, owner),
            )
        body, code, headers = _notice(data)
        headers["Location"] = url_for(".download", revision=revision)
        return body, code, headers

    @bp.get("/<revision>.csv")
    def download(revision):
        owner = reader()
        with closing(connect(database)) as db:
            if not db.execute(
                "SELECT 1 FROM flask_exports WHERE revision=? AND owner=?",
                (revision, owner),
            ).fetchone():
                raise MissingForecast
            data = current(db, owner, revision)
        if data["state"] != "succeeded":
            return _notice(data)
        result = data["result"]
        body = io.StringIO(newline="")
        writer = csv.writer(body)
        writer.writerow(["stock", "trials", "stockouts", "total_shortfall"])
        writer.writerow(
            [
                data["stock"],
                result["trials"],
                result["stockouts"],
                result["totalShortfall"],
            ]
        )
        return Response(
            body.getvalue(),
            mimetype="text/csv",
            headers={"Content-Disposition": 'attachment; filename="inventory.csv"'},
        )

    @bp.cli.command("step")
    @click.argument("revision")
    @click.option("--submit", is_flag=True, help="May spend credits on a queued job.")
    def step(revision, submit):
        """Check one queued export. Without --submit, never launch a job."""
        try:
            with closing(connect(database)) as db:
                row = db.execute(
                    "SELECT owner FROM flask_exports WHERE revision=?", (revision,)
                ).fetchone()
                if not row:
                    raise MissingForecast
                owner = row["owner"]
                data = current(db, owner, revision)
                if submit and _state(data) == "queued":
                    if still_approved(owner, revision) is not True:
                        raise click.ClickException("Approval expired or revoked.")
                    data = start(
                        db, make_client(), owner, revision, retry_unconfirmed=False
                    )
                elif not submit and _state(data) == "pending":
                    data = refresh(db, make_client(), owner, revision)
        except MissingForecast:
            raise click.ClickException("Export not found.") from None
        except Stopped:
            raise click.ClickException("Check the saved state and Runs.") from None
        click.echo(_state(data))

    return bp
