# /// script
# requires-python = ">=3.11"
# dependencies = ["reportlab==5.2.0"]
# ///
"""In an editable first-worker project, build or recover a stock forecast PDF."""

import argparse
import hashlib
import json
import os
import sqlite3
import tempfile
from contextlib import closing
from io import BytesIO

from first_worker.__main__ import DATABASE, work_approved
from first_worker.local import TARGET
from forecasts import current
from inventory_api import Stopped


def render(forecast):
    from reportlab.pdfgen.canvas import Canvas

    result = forecast["result"]
    trials, short = result["trials"], result["stockouts"]
    stream = BytesIO()
    page = Canvas(stream, pagesize=(612, 792), invariant=1)
    page.setTitle("Monthly stock risk")
    page.setFillColor("#163645")
    page.setFont("Helvetica-Bold", 13)
    page.drawString(54, 725, "INVENTORY    /    SIMULATED DEMAND")
    page.setFont("Helvetica-Bold", 32)
    page.drawString(54, 659, f"Starting with {forecast['stock']:,} units")
    page.setFillColor("#006D65")
    page.setFont("Helvetica-Bold", 58)
    page.drawString(54, 550, f"{short / trials:.3%}")
    page.setFillColor("#163645")
    page.setFont("Helvetica", 16)
    page.drawString(54, 515, "of simulated months had demand above starting stock.")
    rows = [
        ("Months simulated", f"{trials:,}"),
        ("Months with enough stock", f"{trials - short:,}"),
        ("Months with a shortage", f"{short:,}"),
        ("Units short across all months", f"{result['totalShortfall']:,}"),
        ("Mean units short per month", f"{result['totalShortfall'] / trials:.2f}"),
    ]
    page.setStrokeColor("#CBD7D9")
    for index, (label, value) in enumerate(rows):
        y = 416 - index * 52
        page.line(54, y + 27, 558, y + 27)
        page.setFont("Helvetica", 14)
        page.drawString(54, y, label)
        page.setFont("Helvetica-Bold", 14)
        page.drawRightString(558, y, value)
    page.setFont("Helvetica", 12)
    page.drawString(
        54,
        95,
        "Each trial starts with the same stock. The mean includes months with no shortage.",
    )
    page.drawString(54, 75, "This local simulation uses synthetic data.")
    page.save()
    return stream.getvalue()


def has_table(db, name):
    return (
        db.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (name,)
        ).fetchone()
        is not None
    )


def selected_revision(db, revision):
    if not has_table(db, "demo_session"):
        if revision is None:
            raise SystemExit(
                "For shop.py, pass --revision with the saved stock revision."
            )
        return revision
    rows = db.execute("SELECT revision FROM demo_session LIMIT 2").fetchall()
    if len(rows) != 1 or (revision is not None and rows[0]["revision"] != revision):
        raise SystemExit("Check the revision for this API session.")
    return rows[0]["revision"]


def snapshot(db, revision):
    revision = selected_revision(db, revision)
    forecast = current(db, 1, revision)
    if forecast["state"] != "succeeded":
        raise SystemExit("Check status first. This forecast needs a saved result.")

    # Match this shop's accepted local run and the result recorded by status.
    row = db.execute(
        """
        SELECT f.run FROM forecasts f
        JOIN demo d ON d.key=f.request_key AND d.run=f.run AND d.stock=f.units
        WHERE f.revision=? AND f.owner=1 AND f.item=1 AND f.sent IS NOT NULL
          AND f.workspace=? AND f.project=? AND f.version=? AND d.answer=f.answer
        """,
        (revision, TARGET.workspace, TARGET.project, TARGET.version),
    ).fetchone()
    if row is None:
        raise SystemExit("No matching local receipt for this shop.")
    return revision, row["run"], json.dumps(forecast, sort_keys=True)


def document(*, build, revision=None):
    mode = "rw" if build else "ro"
    uri = DATABASE.resolve().as_uri() + "?mode=" + mode
    with closing(sqlite3.connect(uri, uri=True)) as db:
        db.row_factory = sqlite3.Row
        if build and revision is None:
            # Only the API walkthrough can finish pending work.
            revision = selected_revision(db, None)
            work_approved()
        db.execute("BEGIN")
        source = snapshot(db, revision)
        saved_revision, run, summary = source
        candidate = None
        if build:
            db.commit()  # Render without holding a database lock.
            candidate = render(json.loads(summary))
            db.execute("BEGIN IMMEDIATE")
            if snapshot(db, revision) != source:
                raise SystemExit("Conflict. Forecast changed during rendering.")
            db.execute("""
                CREATE TABLE IF NOT EXISTS forecast_pdf (
                    revision TEXT PRIMARY KEY, run TEXT NOT NULL, source TEXT NOT NULL,
                    sha256 TEXT NOT NULL, pdf BLOB NOT NULL
                )
            """)
            db.execute(
                "INSERT INTO forecast_pdf VALUES (?,?,?,?,?) "
                "ON CONFLICT(revision) DO NOTHING",
                (*source, hashlib.sha256(candidate).hexdigest(), candidate),
            )
        elif not has_table(db, "forecast_pdf"):
            raise SystemExit("No PDF saved. Run build first.")

        row = db.execute(
            "SELECT run, source, sha256, pdf FROM forecast_pdf WHERE revision=?",
            (saved_revision,),
        ).fetchone()
        if row is None:
            raise SystemExit("No PDF saved. Run build first.")
        if (
            (row["run"], row["source"]) != (run, summary)
            or hashlib.sha256(row["pdf"]).hexdigest() != row["sha256"]
            or (candidate is not None and candidate != row["pdf"])
        ):
            raise SystemExit("Conflict. Saved receipt, forecast or PDF differs.")
        db.commit()
        return row["sha256"], row["pdf"]


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("action", choices=("build", "save"))
    parser.add_argument(
        "--revision",
        help="Use only this completed revision without running the worker.",
    )
    args = parser.parse_args()
    build = args.action == "build"
    if not DATABASE.is_file():
        raise SystemExit("Run this beside the starter's first-worker.sqlite.")
    try:
        digest, data = document(build=build, revision=args.revision)
    except (Stopped, sqlite3.Error):
        raise SystemExit(
            "Check the current shop, revision and local database."
        ) from None
    if not build:
        # Publish only a complete file, without replacing an earlier download.
        try:
            with tempfile.NamedTemporaryFile(dir=".") as copy:
                copy.write(data)
                copy.flush()
                os.link(copy.name, "stock-risk.pdf")
        except FileExistsError:
            raise SystemExit("Move the existing stock-risk.pdf first.") from None
        except OSError:
            raise SystemExit("Save needs a writable folder with hard links.") from None
    print("Stored in SQLite." if build else "Saved stock-risk.pdf.", "SHA-256", digest)


if __name__ == "__main__":
    main()
