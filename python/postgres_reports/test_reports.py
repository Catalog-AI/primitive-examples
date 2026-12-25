"""Real PostgreSQL, synthetic sign-in, ASGI in memory. Run from python/."""

import asyncio
import hashlib
import os
import subprocess
import sys
import unittest
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from multiprocessing import get_context
from pathlib import Path
from threading import Barrier
from unittest.mock import patch
from uuid import UUID, uuid4

import psycopg
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from psycopg.conninfo import make_conninfo
from psycopg.types.json import Jsonb

from first_worker.app_jobs.jobs import REVISION, encode, owner_key

from .db import transaction
from .routes import reports
from .worker import work_one

MARCH = {"invoices": [6000, 2500, 9000, 6000, 3500], "payment": 12000}
OTHER = {"invoices": [12000], "payment": 12000}
SECOND_OWNER = UUID(int=1)


def approved_batch(db, owner, key):
    return db.execute("""
        SELECT revision, batch FROM approved_payments
        WHERE owner_key = %s AND request_id = %s FOR SHARE
    """, (owner_key(owner), key)).fetchone()


def request(database, user, method="GET", lookup=approved_batch):
    app = FastAPI()
    app.include_router(reports(database, lambda: user, lookup))

    async def send():
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as api:
            return await api.request(method, "/reports/march")

    return asyncio.run(send())


def reopen(database, user):
    response = request(database, user)
    response.raise_for_status()
    return response.json()


class ReportsTest(unittest.TestCase):
    def setUp(self):
        base = os.environ.get("TEST_REPORT_DSN", "")
        if not base.strip():
            self.skipTest("Set TEST_REPORT_DSN to a disposable PostgreSQL database.")
        schema = "test_reports_" + uuid4().hex
        self.database = make_conninfo(
            base, options=f"-csearch_path={schema} -clock_timeout=5s -cstatement_timeout=10s"
        )
        with transaction(base) as db:
            db.execute(f"CREATE SCHEMA {schema}")
            db.execute(f"SET LOCAL search_path TO {schema}")
            db.execute(Path(__file__).with_name("schema.sql").read_text())
            db.execute("""
                CREATE TABLE approved_payments (
                    owner_key text, request_id text, revision text NOT NULL, batch jsonb NOT NULL,
                    PRIMARY KEY (owner_key, request_id)
                )
            """)

        def cleanup():
            with transaction(base) as db:
                db.execute(f"DROP SCHEMA {schema} CASCADE")

        self.addCleanup(cleanup)
        with transaction(self.database) as db:
            self.assertEqual(db.execute("SELECT current_schema()").fetchone(), (schema,))
        self.approve(1, MARCH)

    def approve(self, user, batch, revision=REVISION):
        with transaction(self.database) as db:
            db.execute("""
                INSERT INTO approved_payments VALUES (%s, 'march', %s, %s)
                ON CONFLICT (owner_key, request_id)
                DO UPDATE SET revision = EXCLUDED.revision, batch = EXCLUDED.batch
            """, (owner_key(user), revision, Jsonb(batch)))

    def worker(self, expected="Saved one report."):
        run = subprocess.run(
            [sys.executable, "-EB", "-m", "postgres_reports.worker"],
            env={**os.environ, "REPORT_DSN": self.database},
            text=True, capture_output=True, timeout=30,
        )
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(run.stdout.strip(), expected)

    def test_two_submissions_one_report_and_a_fresh_api(self):
        both = Barrier(2, timeout=15)

        def overlap(db, user, key):
            approval = approved_batch(db, user, key)
            both.wait()
            return approval

        with ThreadPoolExecutor(2) as pool:
            attempts = [pool.submit(request, self.database, 1, "POST", overlap) for _ in range(2)]
            first, second = [future.result() for future in attempts]
        self.assertEqual((first.status_code, second.status_code), (202, 202))
        self.assertEqual(first.headers["Location"], "./march")
        self.assertEqual(first.json(), second.json())
        self.assertEqual(first.json(), {
            "id": "march", "state": "pending", "revision": REVISION,
            "inputSha256": hashlib.sha256(encode(MARCH).encode()).hexdigest(),
        })
        with transaction(self.database) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM invoice_reports").fetchone(), (1,))

        self.worker()
        replay = request(self.database, 1, "POST")
        self.assertEqual(replay.status_code, 200)
        with transaction(self.database) as db:
            db.execute("DELETE FROM approved_payments")
        self.assertEqual(request(self.database, 1, "POST").status_code, 403)
        with ProcessPoolExecutor(1, mp_context=get_context("spawn")) as api:
            receipt = api.submit(reopen, self.database, 1).result(timeout=30)
        self.assertEqual(receipt, replay.json())
        self.assertEqual(receipt, {
            **first.json(), "state": "succeeded", "result": {"minimumInvoices": 2},
        })

    def test_an_interrupted_worker_keeps_its_own_report_pending(self):
        self.assertEqual(request(self.database, 1, "POST").status_code, 202)
        self.assertEqual(request(self.database, SECOND_OWNER).status_code, 404)
        self.assertEqual(request(self.database, SECOND_OWNER, "POST").status_code, 403)
        self.approve(SECOND_OWNER, OTHER)
        self.assertEqual(request(self.database, SECOND_OWNER, "POST").status_code, 202)

        def interrupt(batch):
            self.assertEqual(batch, MARCH)
            # A second process must skip our lock, finish the other job and then find none.
            self.worker()
            self.worker("No unlocked reports for this revision.")
            raise InterruptedError

        with patch("first_worker.app_jobs.calculation.calculate", side_effect=interrupt):
            with self.assertRaises(InterruptedError):
                work_one(self.database)
        self.assertEqual(request(self.database, 1).json()["state"], "pending")
        self.assertEqual(reopen(self.database, SECOND_OWNER)["result"], {"minimumInvoices": 1})
        self.worker()
        self.assertEqual(reopen(self.database, 1)["result"], {"minimumInvoices": 2})

    def test_failed_commit_does_not_acknowledge_the_report(self):
        failed_connection = None

        def fail_on_commit(db, user, key):
            nonlocal failed_connection
            failed_connection = db
            db.execute("CREATE TEMP TABLE test_guard (n int UNIQUE DEFERRABLE INITIALLY DEFERRED)")
            db.execute("INSERT INTO test_guard VALUES (1), (1)")
            return approved_batch(db, user, key)

        with self.assertRaises(psycopg.errors.UniqueViolation):
            request(self.database, 1, "POST", fail_on_commit)
        self.assertIsNotNone(failed_connection)
        self.assertTrue(failed_connection.closed)
        self.assertEqual(request(self.database, 1).status_code, 404)
        self.assertEqual(request(self.database, 1, "POST").status_code, 202)
        self.assertEqual(reopen(self.database, 1)["state"], "pending")

    def test_approval_conflicts_and_invalid_sign_in(self):
        self.assertEqual(request(self.database, True).status_code, 403)
        self.assertEqual(request(self.database, 1, "POST").status_code, 202)
        self.approve(1, OTHER)
        self.assertEqual(request(self.database, 1, "POST").status_code, 409)
        self.approve(1, MARCH, "old-release")
        self.assertEqual(request(self.database, 1, "POST").status_code, 409)
        self.worker()
        original = request(self.database, 1)
        self.assertEqual(original.headers["Cache-Control"], "no-store")
        self.assertEqual(original.json()["result"], {"minimumInvoices": 2})
