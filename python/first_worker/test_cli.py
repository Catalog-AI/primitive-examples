"""Drive the terminal worker in a new process with just the standard library."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from forecasts import connect, record_stock, start
from inventory_api import Stopped

from . import local


class WorkCommandTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "first-worker.sqlite"
        local.init(self.path)
        self.db = connect(self.path)
        self.addCleanup(self.db.close)
        # The server pins the first revision and keeps it across restarts.
        self.db.execute("CREATE TABLE demo_session AS SELECT revision FROM stock")
        self.revision = self.db.execute("SELECT revision FROM demo_session").fetchone()[0]
        self.api = local.LocalJob(self.path)

    def work(self, *, error=None):
        process = subprocess.run(
            [sys.executable, "-BS", "-m", "first_worker", "work"],
            cwd=self.path.parent,
            env={**os.environ, "PYTHONPATH": str(Path(__file__).resolve().parents[1])},
            text=True,
            capture_output=True,
            timeout=15,
        )
        if error:
            self.assertEqual(process.returncode, 1)
            self.assertEqual(process.stdout, "")
            self.assertIn(error, process.stderr)
            self.assertNotIn("Traceback", process.stderr)
            return
        self.assertEqual(process.returncode, 0, process.stderr)
        return json.loads(process.stdout)

    def test_work_and_replay_skip_an_older_forecast(self):
        other = record_stock(self.db, 2, 2, 50, local.TARGET)
        start(self.db, self.api, 2, other)
        self.work(error="ready")
        start(self.db, self.api, 1, self.revision)
        expected = {"trials": 100000, "stockouts": 49415, "totalShortfall": 1319085}
        self.assertEqual(self.work(), expected)
        self.assertEqual(self.work(), expected)
        waiting = self.db.execute("SELECT stock FROM demo WHERE answer IS NULL")
        self.assertEqual([row["stock"] for row in waiting], [50])

    def test_work_recovers_the_background_result_before_the_first_get(self):
        start(self.db, self.api, 1, self.revision)
        result = local.work(self.path, self.revision)
        self.assertEqual(self.work(), result)

    def test_work_never_confirms_a_lost_reply(self):
        with self.assertRaises(Stopped):
            start(self.db, local.LocalJob(self.path, lose_reply=True), 1, self.revision)
        self.work(error="unconfirmed")
        self.assertIsNone(self.db.execute("SELECT answer FROM demo").fetchone()[0])
        self.assertIsNone(self.db.execute("SELECT run FROM forecasts").fetchone()[0])

    def test_work_after_a_transfer_leaves_the_old_request_alone(self):
        start(self.db, self.api, 1, self.revision)
        record_stock(self.db, 2, 1, 300, local.TARGET)
        self.work(error="current forecast")
        self.assertIsNone(self.db.execute("SELECT answer FROM demo").fetchone()[0])
