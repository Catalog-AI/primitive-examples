"""Offline tests for local_chat.py. Run from python/.

    python -B -m unittest -v test_local_chat
"""

import json
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from contextlib import closing
from dataclasses import replace
from functools import partial
from pathlib import Path
from unittest.mock import patch

from pydantic_ai import models

import local_chat
from first_worker import local
from forecast_tools import Selection
from inventory_api import Stopped

SCRIPT = Path(local_chat.__file__).resolve()


class LocalChatTest(unittest.TestCase):
    def setUp(self):
        self.enterContext(models.override_allow_model_requests(False))
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.database = Path(folder) / "my shop.db"  # The space is deliberate.

    def cli(self, command, *args):
        """Run one command in its own process. Its stderr stays visible."""
        # Remove site packages from the worker and app processes.
        flags = "-BS" if command in {"prepare", "refresh", "work"} else "-B"
        return subprocess.run(
            [sys.executable, flags, str(SCRIPT), command, str(self.database), *args],
            check=True,
            stdout=subprocess.PIPE,
            text=True,
            timeout=60,
        ).stdout.strip()

    def prepare(self):
        """Prepare in this process, for tests that do not need the CLI."""
        revision = local.init(self.database)
        return Selection(self.database, local_chat.OWNER, revision)

    def queue(self):
        """Return (jobs accepted, results saved) from the worker's own table."""
        with closing(sqlite3.connect(self.database)) as db:
            return db.execute("SELECT count(*), count(answer) FROM demo").fetchone()

    def test_commands_in_separate_processes(self):
        revision = self.cli("prepare")

        def step(command, *options):
            return json.loads(self.cli(command, revision, *options))

        # Declining queues nothing, so the worker has nothing to do.
        self.assertEqual(step("decline"), {"state": "declined"})
        self.assertEqual(step("work"), {"saved": False})
        self.assertEqual(self.queue(), (0, 0))

        # Repeating the same approval does not queue a second job.
        self.assertEqual(step("approve"), {"state": "pending"})
        self.assertEqual(step("approve"), {"state": "pending"})
        self.assertEqual(self.queue(), (1, 0))

        # Lose the worker's reply by ignoring its output. The result is still saved,
        # and working again does not produce another one.
        self.cli("work", revision)
        self.assertEqual(self.queue(), (1, 1))
        self.assertEqual(step("work"), {"saved": False})
        self.assertEqual(self.queue(), (1, 1))

        # Chat reports the app's last saved state, so it changes only after refresh.
        self.assertEqual(step("read", "--share-counts"), {"state": "pending"})
        self.assertEqual(step("refresh"), {"state": "succeeded"})

        # Counts stay private until the app opts in.
        self.assertEqual(step("read"), {"state": "succeeded"})
        self.assertEqual(
            step("read", "--share-counts"),
            {"state": "succeeded", "stockouts": 49415, "trials": 100000},
        )

    def test_lost_submission_reply_is_never_resent(self):
        selected = self.prepare()
        revision = selected.revision

        # The queue accepts the job, but the app never receives its run ID.
        lossy = partial(local.LocalJob, lose_reply=True)
        with patch.object(local, "LocalJob", lossy), self.assertRaises(Stopped):
            local_chat.request(selected, approved_revision=revision)

        # Approving again, now with a working queue, does not resend the request.
        unconfirmed = {"state": "unconfirmed"}
        again = local_chat.request(selected, approved_revision=revision)
        self.assertEqual(again, unconfirmed)
        self.assertEqual(local_chat.read(selected), unconfirmed)

        # The worker runs only confirmed jobs.
        self.assertIsNone(local.work(self.database, revision))
        self.assertEqual(self.queue(), (1, 0))

    def test_approval_must_match_the_owner_and_revision(self):
        selected = self.prepare()
        other = replace(selected, owner=local_chat.OWNER + 1)
        self.assertEqual(
            local_chat.request(other, approved_revision=selected.revision),
            {"state": "unavailable"},
        )
        with self.assertRaises(ValueError):
            local_chat.request(selected, approved_revision="another revision")
        self.assertEqual(local_chat.read(selected), {"state": "ready"})
        self.assertEqual(self.queue(), (0, 0))


if __name__ == "__main__":
    unittest.main()
