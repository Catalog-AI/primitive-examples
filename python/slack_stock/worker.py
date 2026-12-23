"""One private SQLite file for the bot and its local worker."""

import argparse
import json
import sqlite3
from contextlib import closing
from pathlib import Path
from uuid import uuid4

from first_worker import local


def connect(database, *, write=False):
    # Never create an empty queue when the bot starts in another directory.
    mode = "rw" if write else "ro"
    uri = database.resolve().as_uri() + "?mode=" + mode
    return sqlite3.connect(uri, uri=True, timeout=0.05)


def initialize(database):
    local.init(database)  # Refuses existing files. Includes the worker's demo table.
    with closing(connect(database, write=True)) as db:
        db.execute("""
            CREATE TABLE scenarios (
                team TEXT NOT NULL, member TEXT NOT NULL, label TEXT NOT NULL,
                side INTEGER NOT NULL, key TEXT NOT NULL UNIQUE,
                PRIMARY KEY (team, member, label, side)
            )
        """)


def compare(database, owner, label, stocks=None):
    """Save a pair together, or read the original pair without submitting work."""
    with closing(connect(database, write=stocks is not None)) as db, db:
        if stocks is not None:
            db.execute("BEGIN IMMEDIATE")
        rows = db.execute(
            """SELECT stock, answer FROM scenarios JOIN demo USING (key)
               WHERE team=? AND member=? AND label=? ORDER BY side""",
            (*owner, label),
        ).fetchall()
        if not rows:
            if stocks is None:
                return "No comparison saved with that name."
            for side, stock in enumerate(stocks):
                key = uuid4().hex
                db.execute(
                    "INSERT INTO scenarios VALUES (?, ?, ?, ?, ?)",
                    (*owner, label, side, key),
                )
                db.execute(
                    "INSERT INTO demo (key, stock, run) VALUES (?, ?, ?)",
                    (key, stock, "run_" + uuid4().hex),
                )
            return f"Saved both scenarios. Check with /stock-check show {label}."
        if stocks is not None and stocks != [stock for stock, _ in rows]:
            return "That name already has different inputs. Choose another name."

    done = sum(answer is not None for _, answer in rows)
    if done < 2:
        return f"{done}/2 ready. Check with /stock-check show {label}."
    lines = [f"{label} · 100,000 simulated months per stock level"]
    for stock, answer in rows:
        result = json.loads(answer)
        rate = result["stockouts"] / result["trials"]
        missing = result["totalShortfall"] / result["trials"]
        lines.append(
            f"{stock} units · stockout in {rate:.2%} of months · {missing:.2f} missing units/month"
        )
    return "\n".join(lines)


def work(database):
    """Pick up one unfinished side, even if the command process has stopped."""
    with closing(connect(database)) as db:
        db.row_factory = sqlite3.Row
        row = db.execute("""
            SELECT key, run, stock FROM scenarios JOIN demo USING (key)
            WHERE answer IS NULL ORDER BY scenarios.rowid LIMIT 1
        """).fetchone()
    if row is None:
        return "No pending scenario."
    if local.work(database, receipt=dict(row)) is None:
        return "Another worker finished this scenario."
    return "Saved one scenario."


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["init", "work"])
    parser.add_argument("database", type=Path)
    args = parser.parse_args()
    try:
        if args.action == "init":
            initialize(args.database)
        else:
            print(work(args.database))
    except FileExistsError:
        parser.error("Use a new path. This file already exists.")
    except (OSError, sqlite3.Error):
        parser.error("Check the database path and access. Run init once with a new path.")
