"""Exercise real Bolt acknowledgements with synthetic requests, no Slack service."""

import subprocess
import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from .demo import dispatch
from .worker import connect, initialize, work

COMPARE = "compare shelf 275 325"
SHOW = "show shelf"


class SlackStockTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.db = Path(directory.name) / "shop #1.sqlite"
        initialize(self.db)

    def run_worker(self):
        result = subprocess.run(
            [sys.executable, "-B", "-m", "slack_stock.worker", "work", str(self.db)],
            cwd=Path(__file__).resolve().parents[1],
            capture_output=True,
            text=True,
            timeout=30,
            check=True,
        )
        self.assertIn("Saved one scenario.", result.stdout)

    def test_restart_between_scenarios_and_replay_after_lost_reply(self):
        self.assertIn("Saved both", dispatch(self.db, COMPARE))
        self.assertIn("0/2", dispatch(self.db, SHOW))
        self.run_worker()
        self.assertIn("1/2", dispatch(self.db, COMPARE))
        self.assertIn("different inputs", dispatch(self.db, "compare shelf 275 400"))
        self.run_worker()
        expected = (
            "shelf · 100,000 simulated months per stock level\n"
            "275 units · stockout in 76.95% of months · 29.27 missing units/month\n"
            "325 units · stockout in 21.99% of months · 4.29 missing units/month"
        )
        self.assertEqual(expected, dispatch(self.db, SHOW))
        self.assertEqual(expected, dispatch(self.db, COMPARE))
        self.assertIn("No comparison", dispatch(self.db, SHOW, team="TDEMO2"))
        self.assertIn("No comparison", dispatch(self.db, SHOW, user="UDEMO2"))
        self.assertIn("No pending", work(self.db))
        with closing(connect(self.db)) as db:
            self.assertEqual(2, db.execute("SELECT count(*) FROM demo").fetchone()[0])

    def test_same_label_in_another_workspace_or_account(self):
        dispatch(self.db, COMPARE)
        for other in ({"team": "TDEMO2"}, {"user": "UDEMO2"}):
            self.assertIn("No comparison", dispatch(self.db, SHOW, **other))
            self.assertIn("Saved both", dispatch(self.db, "compare shelf 0 600", **other))

    def test_reads_and_bad_inputs_never_queue_or_create_a_database(self):
        missing = self.db.with_name("missing.sqlite")
        self.assertIn("unavailable", dispatch(missing, COMPARE))
        self.assertFalse(missing.exists())
        before = self.db.read_bytes()
        for text in (SHOW, "", "compare shelf 0 601", "compare shelf 5 5", "compare @all 0 1"):
            self.assertNotIn("Saved", dispatch(self.db, text))
        for context in ({"team": ""}, {"user": ""}):
            self.assertIn("workspace and user", dispatch(self.db, COMPARE, **context))
        self.assertEqual(before, self.db.read_bytes())

    def test_lock_and_partial_pair_failure_invite_retry(self):
        with closing(connect(self.db, write=True)) as db:
            db.execute("BEGIN IMMEDIATE")
            self.assertIn("unavailable", dispatch(self.db, COMPARE))
            db.rollback()
            db.execute("""
                CREATE TRIGGER stop_second BEFORE INSERT ON scenarios WHEN NEW.side=1
                BEGIN SELECT RAISE(ABORT, 'simulation'); END
            """)
            self.assertIn("unavailable", dispatch(self.db, COMPARE))
            self.assertEqual(0, db.execute("SELECT count(*) FROM demo").fetchone()[0])
            db.execute("DROP TRIGGER stop_second")
        self.assertIn("Saved both", dispatch(self.db, COMPARE))

    def test_worker_ignores_unrelated_receipts(self):
        with closing(connect(self.db, write=True)) as db, db:
            db.execute("INSERT INTO demo VALUES ('other', 300, 'outside', NULL)")
        self.assertIn("No pending", work(self.db))
