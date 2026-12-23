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


def snapshot(db):
    # Bind to the same local shop, item and accepted run as the starter.
    row = db.execute("""
        SELECT f.revision, f.run FROM demo_session
        JOIN forecasts f USING (revision)
        JOIN demo d ON d.key=f.request_key AND d.run=f.run AND d.stock=f.units
        WHERE f.owner=1 AND f.item=1
    """).fetchone()
    if row is None:
        raise SystemExit("No approved local forecast for this shop.")
    forecast = current(db, 1, row["revision"])
    if forecast["state"] != "succeeded":
        raise SystemExit("Finish the approved forecast with build first.")
    return row["revision"], row["run"], json.dumps(forecast, sort_keys=True)


def document(*, build):
    if build:
        work_approved()  # Can finish a pending local approval. Never submits one.
    mode = "rw" if build else "ro"
    uri = DATABASE.resolve().as_uri() + "?mode=" + mode
    with closing(sqlite3.connect(uri, uri=True)) as db:
        db.row_factory = sqlite3.Row
        db.execute("BEGIN")
        source = snapshot(db)
        revision, run, summary = source
        candidate = None
        if build:
            db.commit()  # Render without holding a database lock.
            candidate = render(json.loads(summary))
            db.execute("BEGIN IMMEDIATE")
            if snapshot(db) != source:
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
        elif not db.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='forecast_pdf'"
        ).fetchone():
            raise SystemExit("No PDF saved. Run build first.")

        row = db.execute(
            "SELECT run, source, sha256, pdf FROM forecast_pdf WHERE revision=?",
            (revision,),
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
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("build", "save"))
    build = parser.parse_args().action == "build"
    if not DATABASE.is_file():
        raise SystemExit("Run this beside the starter's first-worker.sqlite.")
    try:
        digest, data = document(build=build)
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
