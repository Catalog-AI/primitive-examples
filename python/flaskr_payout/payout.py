"""An operator queues a synthetic report. Authors can only read their own."""

from pathlib import Path

import click
from flask import g

from .report_jobs.jobs import Conflict, Jobs

KEY = "demo-payout"
BATCH = {"invoices": [50, 75], "payment": 125}


def init_app(app, get_db):
    app.config.setdefault("PAYOUT_DB", Path(app.instance_path) / "payouts.sqlite")

    @app.cli.command("queue-payout")
    @click.argument("username")
    def queue_payout(username):
        """Review one author's invoice calculation. No money moves."""
        row = get_db().execute(
            "SELECT id FROM user WHERE username = ?", (username,)
        ).fetchone()
        if row is None:
            raise click.ClickException("Unknown author.")
        owner = row["id"]
        jobs = Jobs(app.config["PAYOUT_DB"])
        if jobs.read(owner, KEY) is not None:
            click.echo("Receipt already exists. Read /my-payout before doing anything else.")
            return
        click.echo(f"Author {owner}, request {KEY}, cents {BATCH}")
        click.echo(f"Calculation SHA-256 {jobs.revision}")
        click.confirm("Approve this calculation?", abort=True)
        try:
            receipt = jobs.submit(owner, KEY, BATCH)
        except Conflict:
            raise click.ClickException("Different work already saved for this ID.") from None
        click.echo(f"{receipt['state']} at /my-payout for author {owner}")

    @app.get("/my-payout")
    def my_payout():
        headers = {"Cache-Control": "private, no-store"}
        if g.user is None:
            return {"error": "Sign in first"}, 401, headers
        receipt = Jobs(app.config["PAYOUT_DB"]).read(g.user["id"], KEY)
        if receipt is None:
            return {"error": "No report"}, 404, headers
        return receipt, 200, headers
