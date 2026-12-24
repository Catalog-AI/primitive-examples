"""Keep a DuckDB writer open while a worker checks one synthetic payment."""

import hashlib
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import duckdb

from report_jobs.jobs import Jobs, encode

# This request checks a count using the payment and ordered invoice amounts.
PAYMENT, KEY = 17, "payment-17-v1"
REVISION = "c30f883cd0d825adebbfa73f635be3e89ac3d5fa3bfb42c727e70d6f8bd30407"
APPROVED = {"payment": 125, "invoices": [50, 75, 100]}


def snapshot(db, owner, payment):
    # Read both sides in one statement. An extra row detects truncation.
    rows = db.execute("""
        SELECT p.cents, i.cents
        FROM payments p JOIN open_invoices i USING (owner_id, customer_id)
        WHERE p.owner_id = ? AND p.payment_id = ?
        ORDER BY i.invoice_id LIMIT 101
    """, [owner, payment]).fetchall()
    if not 1 <= len(rows) <= 100:
        return None
    return {"payment": rows[0][0], "invoices": [amount for _, amount in rows]}


def queue_demo(db, jobs):
    # Recheck the original approval against the source, including on retries.
    batch = snapshot(db, 7, PAYMENT)
    if jobs.revision != REVISION or batch != APPROVED:
        return False
    jobs.submit(7, KEY, batch)  # Ignore the reply after the queue commits.
    return True


def current_report(db, jobs, owner):
    saved = jobs.read(owner, KEY)
    if saved is None:
        return {"state": "missing"}
    batch = snapshot(db, owner, PAYMENT)
    if batch != APPROVED or jobs.revision != REVISION or saved["revision"] != REVISION:
        return {"state": "stale"}
    if saved["inputSha256"] != hashlib.sha256(encode(batch).encode()).hexdigest():
        return {"state": "stale"}
    return saved


def demo(root):
    warehouse = root / "shop.duckdb"
    jobs = Jobs(root / "reports.sqlite")
    jobs.init()
    config = {"threads": 1, "memory_limit": "48MB", "enable_external_access": False}
    with duckdb.connect(str(warehouse), config=config) as db:
        db.execute("""
            CREATE TABLE payments(owner_id INT, customer_id INT, payment_id INT, cents INT,
                                  PRIMARY KEY(owner_id, payment_id));
            CREATE TABLE open_invoices(owner_id INT, customer_id INT, invoice_id INT, cents INT,
                                       PRIMARY KEY(owner_id, invoice_id));
            INSERT INTO payments VALUES (7, 1, 17, 125), (8, 1, 17, 125);
            INSERT INTO open_invoices VALUES
                (7, 1, 11, 50), (7, 1, 12, 75), (7, 1, 13, 100),
                (7, 2, 14, 125), (8, 1, 11, 125);
        """)
        if not queue_demo(db, jobs):
            raise ValueError("Expected the original calculation and approved demo inputs.")

    with duckdb.connect(str(warehouse), config=config) as db:
        pending = current_report(db, jobs, 7)
        assert pending["state"] == "pending"
        print("Pending", flush=True)
        # Only this test driver waits for the worker. The app keeps its writer open.
        subprocess.run(
            [sys.executable, "-EBS", "-m", "report_jobs", "work", str(jobs.path)],
            cwd=Path(__file__).resolve().parent, check=True, timeout=30,
        )
        saved = current_report(db, jobs, 7)
        assert saved["result"] == {"minimumInvoices": 2}
        assert current_report(db, jobs, 8) == {"state": "missing"}
        print(saved["result"])
        db.execute("INSERT INTO open_invoices VALUES (7, 1, 15, 125)")
        assert current_report(db, jobs, 7) == {"state": "stale"}

    # Reopen both stores as a fresh app would. A refresh cannot reapprove the old request.
    jobs = Jobs(jobs.path)
    with duckdb.connect(str(warehouse), config=config) as db:
        assert current_report(db, jobs, 7) == {"state": "stale"}
        if queue_demo(db, jobs):
            raise AssertionError("An old approval was reused for a changed report.")
        assert jobs.read(7, KEY) == saved
        assert snapshot(db, 7, PAYMENT)["invoices"] == [50, 75, 100, 125]
        print("Stale after refresh. Original receipt preserved.")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O so the checks execute.")
    with TemporaryDirectory() as directory:
        demo(Path(directory).resolve())
