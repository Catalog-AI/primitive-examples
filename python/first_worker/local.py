"""One synthetic shop and one deterministic job. Shared by FastAPI, Solara and Django."""

import json
import secrets
from contextlib import closing
from pathlib import Path

from forecasts import _validated_output, connect, initialize, record_stock, refresh, start
from inventory_api import Stopped, Target

TARGET = Target("ws_" + "1" * 32, "prj_" + "2" * 32, "ver_" + "3" * 32)


def calculate(stock):
    """Simulate monthly demand for a whole stock count from 0 to 10,000.

    Pure and repeatable. Edit the demand here, but keep 100,000 trials, whole
    monthly demand from 0 to 600 and these three integer result fields.
    """
    seed = 41
    count = shortfall = 0
    for _ in range(100_000):
        demand = 0
        for _ in range(30):
            # Each day sells 0 to 20 units.
            seed = (seed * 48271) % 2147483647
            demand += seed * 21 // 2147483647
        if demand > stock:
            count += 1
            shortfall += demand - stock
    return {"trials": 100000, "stockouts": count, "totalShortfall": shortfall}


def init(database):
    """Prepare one private shop and return its stock revision without starting work."""
    database.touch(mode=0o600, exist_ok=False)
    with closing(connect(database)) as db:
        initialize(db)
        revision = record_stock(db, 1, 1, 300, TARGET)
        db.execute(
            "CREATE TABLE demo (key TEXT PRIMARY KEY, stock INTEGER, "
            "run TEXT UNIQUE, answer TEXT)"
        )
    return revision


def _open(database):
    if not Path(database).is_file():
        raise FileNotFoundError("Missing local forecast database.")
    return connect(database)


def approve(database, revision):
    """Approve this shop's local request. Never resend an unconfirmed request."""
    with closing(_open(database)) as db:
        return start(db, LocalJob(database), 1, revision, retry_unconfirmed=False)


def status(database, revision):
    """Check this shop's saved request without submitting or running it."""
    with closing(_open(database)) as db:
        return refresh(db, LocalJob(database), 1, revision)


class LocalJob:
    target = TARGET

    def __init__(self, database, *, lose_reply=False):
        self.database = database
        self.lose_reply = lose_reply

    def estimate(self):
        return {"available": True}

    def _submit_prechecked(self, stock, key):
        with closing(connect(self.database)) as db:
            created = db.execute(
                "INSERT INTO demo(key, stock, run) VALUES (?, ?, ?) "
                "ON CONFLICT(key) DO NOTHING",
                (key, stock, "run_" + secrets.token_hex(16)),
            )
            if created.rowcount and self.lose_reply:
                raise Stopped("Simulated lost reply after acceptance")
            job = db.execute("SELECT * FROM demo WHERE key=?", (key,)).fetchone()
            if stock != job["stock"]:
                raise Stopped("Input changed")
            return job["run"]

    def read(self, run):
        with closing(connect(self.database)) as db:
            answer = db.execute(
                "SELECT answer FROM demo WHERE run=?", (run,)
            ).fetchone()[0]
        if answer is None:
            return {"status": "queued"}
        return {"status": "succeeded", "output": json.loads(answer)}


def work(database, revision=None, *, receipt=None):
    """Run one synthetic forecast, optionally restricted to a revision or receipt."""
    with closing(_open(database)) as db:
        if receipt is not None:
            if revision is not None:
                raise ValueError("Choose a revision or a receipt")
            job = db.execute(
                """SELECT * FROM demo WHERE key=:key AND run=:run
                   AND stock=:stock AND answer IS NULL""",
                receipt,
            ).fetchone()
            if job is None:
                return
        elif revision is None:
            job = db.execute("SELECT * FROM demo WHERE answer IS NULL").fetchone()
            if job is None:
                raise SystemExit("No waiting forecast")
        else:
            # A response callback can only pick up its own current, confirmed job.
            job = db.execute(
                """SELECT d.* FROM demo d
                   JOIN forecasts f ON d.run=f.run AND d.key=f.request_key
                       AND d.stock=f.units
                   JOIN stock USING (owner,item,revision)
                   WHERE f.revision=? AND d.answer IS NULL""",
                (revision,),
            ).fetchone()
            if job is None:
                return
        result = calculate(job["stock"])
        saved = db.execute(
            "UPDATE demo SET answer=? WHERE run=? AND answer IS NULL",
            (_validated_output(result, job["stock"]), job["run"]),
        )
        if not saved.rowcount:
            if revision is not None or receipt is not None:
                return
            raise SystemExit("Another worker already saved this result")
        return result
