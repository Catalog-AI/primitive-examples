"""Export overlapping batches of synthetic local receipts for Nushell."""

import json
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory

from first_worker import local
from forecasts import connect, record_stock


def snapshot(database):
    receipts, runs = [], []
    with closing(connect(database)) as db:
        for row in db.execute(
            """SELECT run, version, project, request_key, terminal, answer
               FROM forecasts JOIN stock USING (owner, item, revision)
               WHERE owner = 1 AND run IS NOT NULL ORDER BY item"""
        ):
            identity = {"id": row["run"], "job": "inventory", "versionId": row["version"]}
            receipts.append(dict(identity, projectId=row["project"], key=row["request_key"]))
            if row["terminal"]:
                output = json.loads(row["answer"]) if row["answer"] else None
                runs.append(dict(identity, status=row["terminal"], output=output))
    return receipts, runs


def demo(database):
    first = local.init(database)
    local.approve(database, first)
    local.work(database, first)
    local.status(database, first)
    early_receipts, early_runs = snapshot(database)

    with closing(connect(database)) as db:
        second = record_stock(db, 1, 2, 320, local.TARGET)
    local.approve(database, second)
    local.work(database, second)
    # The worker finished, but the app has only read the first result.
    receipts, runs = snapshot(database)
    local.status(database, second)
    _, complete = snapshot(database)
    return {
        "receipts": early_receipts + receipts,
        "overlap": early_runs + runs,
        "partial": runs,
        "complete": complete,
    }


if __name__ == "__main__":
    with TemporaryDirectory() as directory:
        print(json.dumps(demo(Path(directory) / "shop.sqlite")))
