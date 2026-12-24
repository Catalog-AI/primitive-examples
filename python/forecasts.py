"""Owner-scoped restocking example. One SQLite connection per request."""

import json
import re
import secrets
import sqlite3
import time
from contextlib import contextmanager

from inventory_api import Inventory, Stopped, Target, require


class MissingForecast(Stopped):
    """Use one response for stale revisions and for missing access."""


def connect(path):
    db = sqlite3.connect(path, isolation_level=None)
    db.row_factory = sqlite3.Row
    return db


def initialize(db):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS stock (
            item INTEGER PRIMARY KEY, owner INTEGER NOT NULL, revision TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS forecasts (
            revision TEXT PRIMARY KEY, item INTEGER NOT NULL, owner INTEGER NOT NULL,
            units INTEGER NOT NULL, workspace TEXT NOT NULL, project TEXT NOT NULL,
            version TEXT NOT NULL, request_key TEXT UNIQUE NOT NULL, sent INTEGER,
            run TEXT UNIQUE, terminal TEXT, answer TEXT
        );
    """)


@contextmanager
def _write(db):
    db.execute("BEGIN IMMEDIATE")
    try:
        yield
        db.commit()
    except BaseException:
        db.rollback()
        raise


def _valid_id(number):
    return type(number) is int and 0 < number < 2**63


def record_stock(db, owner: int, item: int, units: int, target: Target) -> str:
    """Trusted inventory writes only. Transfers and edits both replace the revision."""
    require(_valid_id(owner) and _valid_id(item), "Invalid owner or item")
    require(type(units) is int and 0 <= units <= 10000, "Invalid stock")
    revision = secrets.token_hex(16)
    with _write(db):
        db.execute(
            """INSERT INTO forecasts
               (revision,item,owner,units,workspace,project,version,request_key)
               VALUES (?,?,?,?,?,?,?,?)""",
            (
                revision,
                item,
                owner,
                units,
                target.workspace,
                target.project,
                target.version,
                secrets.token_hex(16),
            ),
        )
        db.execute(
            """INSERT INTO stock VALUES (?,?,?)
               ON CONFLICT(item) DO UPDATE SET owner=excluded.owner,revision=excluded.revision""",
            (item, owner, revision),
        )
    return revision


def _current(db, owner, revision):
    message = "No current forecast for this owner"
    if (
        not _valid_id(owner)
        or not isinstance(revision, str)
        or not re.fullmatch(r"[0-9a-f]{32}", revision)
    ):
        raise MissingForecast(message)
    row = db.execute(
        """SELECT f.* FROM forecasts f JOIN stock USING(item,owner,revision)
           WHERE owner=? AND revision=?""",
        (owner, revision),
    ).fetchone()
    if row is None:
        raise MissingForecast(message)
    return row


def _bound(db, api, owner, revision):
    row = _current(db, owner, revision)
    require(
        Target(row["workspace"], row["project"], row["version"]) == api.target,
        "Wrong forecast target",
    )
    return row


def current(db, owner: int, revision: str) -> dict:
    """Local reads never submit or fetch. Run IDs and service keys stay private."""
    row = _current(db, owner, revision)
    state = "ready"
    if row["sent"] is not None:
        state = "pending" if row["run"] else "unconfirmed"
    result = {"state": row["terminal"] or state, "stock": row["units"]}
    if row["answer"]:
        result["result"] = json.loads(row["answer"])
    return result


def start(
    db, api: Inventory, owner: int, revision: str, *, retry_unconfirmed: bool = True
) -> dict:
    """Explicit, cost-authorized start or retry. No database lock over the network."""
    if _bound(db, api, owner, revision)["run"]:
        return current(db, owner, revision)
    quote = api.estimate()
    with _write(db):
        row = _bound(db, api, owner, revision)
        # Another approval can send while this one checks its quote.
        # Only a caller authorized to reconcile may repeat that request.
        if row["run"] or (row["sent"] is not None and not retry_unconfirmed):
            return current(db, owner, revision)
        now = int(time.time())
        if row["sent"] is None:
            require(quote["available"], "Insufficient project or workspace budget")
            db.execute("UPDATE forecasts SET sent=? WHERE revision=?", (now, revision))
        else:
            # The original hold may have used the last available seconds. Let
            # the service look up this key before it checks new-run capacity.
            require(0 <= now - row["sent"] < 3600, "Check Runs before proceeding")

    run = api._submit_prechecked(row["units"], row["request_key"])
    with _write(db):
        # Preserve a late receipt for reconciliation even if stock has changed.
        changed = db.execute(
            """UPDATE forecasts SET run=? WHERE revision=? AND (run IS NULL OR run=?)""",
            (run, revision, run),
        )
        require(changed.rowcount == 1, "Conflicting run receipts")
    return current(db, owner, revision)


def _validated_output(value, units):
    fields = {"trials", "stockouts", "totalShortfall"}
    require(isinstance(value, dict) and set(value) == fields)
    require(all(type(n) is int for n in value.values()))
    count, shortfall = value["stockouts"], value["totalShortfall"]
    require(
        value["trials"] == 100000
        and 0 <= count <= 100000
        and count <= shortfall <= count * max(0, 600 - units),
        "Unexpected forecast values",
    )
    return json.dumps(value, sort_keys=True)


def refresh(
    db, api: Inventory, owner: int, revision: str, *, validate=_validated_output
) -> dict:
    """One observation. Never replay a job to obtain a missing result."""
    row = _bound(db, api, owner, revision)
    if row["run"] and not row["terminal"]:
        info = api.read(row["run"])
        status = info.get("status")
        if status in ("succeeded", "failed", "cancelled", "timed_out"):
            answer = None
            if status == "succeeded":
                answer = validate(info.get("output"), row["units"])
            with _write(db):
                saved = _bound(db, api, owner, revision)
                require(saved["run"] == row["run"])
                if saved["terminal"] is None:
                    db.execute(
                        "UPDATE forecasts SET terminal=?,answer=? WHERE revision=?",
                        (status, answer, revision),
                    )
                else:
                    require(saved["terminal"] == status and saved["answer"] == answer)
        else:
            require(
                status
                in ("queued", "starting", "running", "retry_wait", "cancel_requested")
            )
    return current(db, owner, revision)
