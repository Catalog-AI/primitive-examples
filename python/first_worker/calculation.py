"""One approved batch. The API and receipt reader never import the user's model."""

import json
import re

from forecasts import _bound, refresh, start
from inventory_api import Stopped, require

from . import local


def validate(value, _units):
    """Keep the complete response within the CLI reader's 4096-byte limit."""
    require(type(value) is dict and 1 <= len(value) <= 24, "Expected named totals")
    for key, number in value.items():
        require(type(key) is str and re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{0,31}", key))
        require(type(number) is int and abs(number) < 2**53, "Expected a safe integer")
    return json.dumps(value, sort_keys=True)


def _public(data, revision):
    result = {"revision": revision, "state": data["state"]}
    if data["state"] == "succeeded":
        validate(data.get("result"), None)
        result["result"] = data["result"]
    return result


def approve(db, job, owner, revision):
    data = start(db, job, owner, revision, retry_unconfirmed=False)
    return _public(data, revision)


def status(db, job, owner, revision):
    return _public(refresh(db, job, owner, revision, validate=validate), revision)


def work(db, job, revision):
    # Only a confirmed, current receipt can select a batch. Check again when
    # saving, without holding a SQLite write lock during the calculation.
    row = _bound(db, job, 1, revision)
    require(row["sent"] is not None and row["run"] and row["terminal"] is None)
    match = (row["run"], row["request_key"], row["units"])
    if not db.execute(
        "SELECT 1 FROM demo WHERE run=? AND key=? AND stock=? AND answer IS NULL",
        match,
    ).fetchone():
        return
    local.check_calculation(db)
    try:
        from .model import INPUT, calculate

        answer = validate(calculate(INPUT), None)
    except Exception as error:
        raise Stopped("Calculation failed or returned invalid totals") from error
    local.check_calculation(db)
    db.execute(
        """UPDATE demo SET answer=?
           WHERE run=? AND key=? AND stock=? AND answer IS NULL
           AND EXISTS (
               SELECT 1 FROM forecasts f JOIN stock USING (owner,item,revision)
               WHERE f.owner=1 AND f.revision=? AND f.run=demo.run
                 AND f.request_key=demo.key AND f.units=demo.stock
                 AND f.terminal IS NULL
           )""",
        (answer, *match, revision),
    )
