"""Finish at most one short, repeatable invoice calculation."""

import json
import os

import psycopg

from first_worker.app_jobs.jobs import REVISION, check_source, encode
from first_worker.app_jobs.routes import Batch

from .db import transaction


def work_one(database):
    with transaction(database) as db:
        job = db.execute("""
            SELECT id, payload FROM invoice_reports
            WHERE revision = %s AND result IS NULL
            ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED
        """, (REVISION,)).fetchone()
        if job is None:
            return False

        # Hold the row lock only for this small CPU calculation and its write.
        job_id, payload = job
        check_source()
        from first_worker.app_jobs.calculation import calculate

        batch = Batch.model_validate(json.loads(payload)).model_dump()
        answer = encode(calculate(batch))
        check_source()
        updated = db.execute("""
            UPDATE invoice_reports SET result = %s
            WHERE id = %s AND result IS NULL
        """, (answer, job_id))
        if updated.rowcount != 1:
            raise RuntimeError("Could not save this report. Check its receipt.")
    return True


if __name__ == "__main__":
    dsn = os.environ.get("REPORT_DSN", "")
    if not dsn.strip():
        raise SystemExit("Set REPORT_DSN to the same database as the app.")
    try:
        saved = work_one(dsn)
    except psycopg.Error:
        raise SystemExit("Database error. Check the original receipt before retrying.") from None
    print("Saved one report." if saved else "No unlocked reports for this revision.")
