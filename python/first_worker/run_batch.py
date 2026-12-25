"""Run beside first_worker/ in a private --calculation project, without HTTP."""

import argparse
import json
import sqlite3
from contextlib import closing
from pathlib import Path

from first_worker import CALCULATION, local
from first_worker.__main__ import DATABASE
from forecasts import MissingForecast
from inventory_api import Stopped


def run(action, revision):
    job = local.LocalJob(DATABASE)
    # Only prepare may create a database. Use the worker's autocommit convention.
    uri = DATABASE.resolve().as_uri() + "?mode=rw"
    with closing(sqlite3.connect(uri, uri=True, isolation_level=None)) as db:
        db.row_factory = sqlite3.Row
        if db.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='demo_session'"
        ).fetchone():
            raise SystemExit("Use the FastAPI commands in this project.")
        saved = CALCULATION.status(db, job, 1, revision)
        if action != "status" and saved["state"] == "unconfirmed":
            raise SystemExit("Approval unconfirmed. Check the saved receipt.")
        if action == "work" and saved["state"] == "ready":
            raise SystemExit("The batch has not been approved.")
        if action == "approve" and saved["state"] == "ready":
            return CALCULATION.approve(db, job, 1, revision)
        if action == "work" and saved["state"] == "pending":
            CALCULATION.work(db, job, revision)
            return CALCULATION.status(db, job, 1, revision)
        return saved


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("prepare", "approve", "work", "status"))
    parser.add_argument("revision", nargs="?")
    args = parser.parse_args()
    if CALCULATION is None or Path.cwd() != Path(__file__).resolve().parent:
        parser.error("Run in the original --calculation folder beside first_worker/.")
    if args.action == "prepare":
        if args.revision is not None or not Path("first_worker/model.py").is_file():
            parser.error("Prepare takes no revision and needs first_worker/model.py.")
        print(local.init(DATABASE))
    elif args.revision is None:
        parser.error("Supply the saved revision. Check python3 -EBS -m first_worker receipt.")
    else:
        print(json.dumps(run(args.action, args.revision)))


if __name__ == "__main__":
    try:
        main()
    except FileExistsError:
        raise SystemExit("Keep this project. Run python3 -EBS -m first_worker receipt.") from None
    except (OSError, sqlite3.Error):
        raise SystemExit("Check the original directory and calculation.sqlite.") from None
    except MissingForecast:
        raise SystemExit("Check the original project and saved revision.") from None
    except Stopped as error:
        raise SystemExit(str(error)) from None
