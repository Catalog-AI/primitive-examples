"""Run from python/ with python -m unittest gradio_stock.test_demo."""

import io
import os
import subprocess
import sys
import unittest
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from first_worker import local
from forecasts import connect
from gradio_stock.__main__ import callbacks, work


class ForecastTest(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.database = Path(directory.name) / "gradio-stock.sqlite"
        self.revision = local.init(self.database)
        self.queue, self.check = callbacks(self.database, self.revision)

    def test_reopened_callbacks_and_another_margin(self):
        self.assertIn("Ready", self.check("$5"))
        self.assertIn("Choose", self.queue("$99"))
        with patch.object(local, "calculate", side_effect=AssertionError):
            self.assertIn("Pending", self.queue("$5"))
            self.assertIn("Pending", self.queue("$10"))
        output = subprocess.check_output(
            [
                sys.executable, "-P", "-B", "-S", "-m", "gradio_stock",
                "work", self.revision,
            ],
            cwd=self.database.parent,
            env={**os.environ, "PYTHONPATH": str(Path(__file__).resolve().parents[1])},
            text=True,
        )
        self.assertIn("1,319,085 missed sales", output)
        _, reopened = callbacks(self.database, self.revision)
        with patch.object(local, "calculate", side_effect=AssertionError):
            self.assertIn("49,415 of 100,000", reopened("$5"))
            self.assertIn("$65.95", reopened("$5"))
            self.assertIn("$131.91", reopened("$10"))
            self.assertIn("$65.95", self.queue("$5"))
        with closing(connect(self.database)) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM demo").fetchone()[0], 1)

    def test_lost_reply_does_not_approve_a_second_request(self):
        lost = local.LocalJob(self.database, lose_reply=True)
        with patch.object(local, "LocalJob", return_value=lost):
            self.assertIn("Could not confirm", self.queue("$5"))
        with patch.object(
            local.LocalJob, "_submit_prechecked", side_effect=AssertionError
        ):
            self.assertIn("Unconfirmed", self.check("$5"))
            self.assertIn("Unconfirmed", self.queue("$5"))

    @patch("sys.stderr", new_callable=io.StringIO)
    @patch("gradio_stock.__main__.time")
    def test_watch_picks_up_only_after_approval(self, clock, _stderr):
        def approve(_delay):
            self.assertIn("Ready", self.check("$5"))
            self.assertIn("Pending", self.queue("$5"))

        clock.monotonic.side_effect = [0, 1, 2]
        clock.sleep.side_effect = approve
        forecast = work(self.database, self.revision, watch=True)
        self.assertEqual(forecast["result"]["stockouts"], 49_415)
        clock.sleep.assert_called_once_with(0.5)

    @patch("sys.stderr", new_callable=io.StringIO)
    @patch("gradio_stock.__main__.time")
    def test_watch_expires_without_picking_up_an_unconfirmed_job(self, clock, _stderr):
        lost = local.LocalJob(self.database, lose_reply=True)
        with patch.object(local, "LocalJob", return_value=lost):
            self.assertIn("Could not confirm", self.queue("$5"))
        clock.monotonic.side_effect = [0, 59.75, 60]
        with patch.object(local, "work", side_effect=AssertionError):
            with self.assertRaises(SystemExit) as expired:
                work(self.database, self.revision, watch=True)
        self.assertEqual(expired.exception.code, 3)
        clock.sleep.assert_called_once_with(0.25)
        self.assertIn("Unconfirmed", self.check("$5"))

    def test_wrong_revision_cannot_read_or_approve(self):
        self.assertIn("Ready", self.check("$1"))
        queue, check = callbacks(self.database, "invalid")
        self.assertIn("Could not confirm", queue("$5"))
        self.assertIn("Could not confirm", check("$5"))
        self.assertIn("Ready", self.check("$5"))
