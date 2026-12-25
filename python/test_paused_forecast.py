"""Offline checks for paused_forecast.py. TestModel and a temporary database only."""

import json
import subprocess
import sys
import tempfile
import unittest
from contextlib import closing
from dataclasses import replace
from pathlib import Path
from unittest.mock import patch

from pydantic_ai import models

from first_worker import local
from forecast_tools import Selection
from forecasts import connect, record_stock
from inventory_api import Stopped
from paused_forecast import OWNER, ask, resume


def answer(state):  # The reused status read predates the pause, so it stays ready.
    return {"forecast_status": {"state": "ready"}, "request_forecast": {"state": state}}


class PausedForecastTest(unittest.TestCase):
    def setUp(self):
        self.enterContext(models.override_allow_model_requests(False))
        self.path = Path(self.enterContext(tempfile.TemporaryDirectory())) / "demo.db"
        self.revision = local.init(self.path)
        self.selected = Selection(self.path, OWNER, self.revision)

    def sql(self, query, *values):
        with closing(connect(self.path)) as db:
            return [tuple(row) for row in db.execute(query, values)]

    def jobs(self):
        return self.sql("SELECT key, stock, run FROM demo")

    def cli(self, command):
        script = Path(__file__).resolve().with_name("paused_forecast.py")
        args = [sys.executable, "-B", script, command, self.path, self.revision]
        done = subprocess.run(args, capture_output=True, text=True, timeout=60)
        self.assertEqual(done.returncode, 0, done.stderr)
        return done.stdout

    def test_resume_in_new_process_then_replay_after_completion(self):
        self.assertIn("The status read is saved", self.cli("ask"))
        ((pending, messages),) = self.sql("SELECT pending, messages FROM paused_runs")
        self.assertEqual(json.loads(pending)["calls"][0]["tool_name"], "request_forecast")
        result = json.loads(messages)[-1]["parts"][0]
        self.assertEqual(result["tool_name"], "forecast_status")
        self.assertEqual(result["content"], {"state": "ready"})
        self.assertEqual(self.jobs(), [])
        self.assertEqual(json.loads(self.cli("approve")), answer("pending"))
        submitted = self.jobs()
        self.assertEqual(len(submitted), 1)
        local.work(self.path, self.revision)
        self.assertEqual(local.status(self.path, self.revision)["state"], "succeeded")
        with patch("forecast_tools.start") as start:
            replay = resume(self.selected, "approve")
        start.assert_not_called()
        self.assertEqual(json.loads(replay), answer("succeeded"))
        self.assertEqual(self.jobs(), submitted)

    def test_decline_is_final_and_queues_nothing(self):
        ask(self.selected)
        declined = resume(self.selected, "decline")
        self.assertEqual(json.loads(declined), answer("declined"))
        with self.assertRaisesRegex(Stopped, "decision is decline"):
            resume(self.selected, "approve")
        self.assertEqual(self.jobs(), [])

    def test_incomplete_or_mismatched_history_never_submits(self):
        ask(self.selected)
        ((pending, messages),) = self.sql("SELECT pending, messages FROM paused_runs")
        history = json.loads(messages)[:-1]  # Drop the saved status result.
        no_result = json.dumps(history)
        calls = history[-1]["parts"]
        history[-1]["parts"] = [c for c in calls if c["tool_name"] == "request_forecast"]
        cases = (
            ("no call", json.dumps({**json.loads(pending), "calls": []}), messages),
            ("other revision", pending.replace(self.revision, "other"), messages),
            ("no status result", pending, no_result),
            ("no status call or result", pending, json.dumps(history)),
        )
        for name, *broken in cases:
            with self.subTest(name):
                self.sql("UPDATE paused_runs SET pending=?, messages=?", *broken)
                with self.assertRaises(ValueError):
                    resume(self.selected, "approve")
                self.assertEqual(self.jobs(), [])

    def test_other_owner_or_revision_is_refused(self):
        ask(self.selected)
        with self.assertRaises(Stopped):  # Checked while the revision is current.
            resume(replace(self.selected, owner=2), "approve")
        with closing(connect(self.path)) as db:
            newer = record_stock(db, OWNER, 1, 250, local.TARGET)
        for revision in (self.revision, newer):  # Stale, then never paused.
            with self.assertRaises(Stopped):
                resume(replace(self.selected, revision=revision), "approve")
        self.assertEqual(self.jobs(), [])
