import asyncio
import json
import subprocess
import sys
import tempfile
import threading
import unittest
from contextlib import closing
from pathlib import Path
from unittest import mock

import async_stock
from first_worker import local
from forecasts import MissingForecast, start
from inventory_api import Stopped


class AsyncStockTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.database = self.folder / "stock.sqlite3"

    def jobs(self):
        with closing(local.connect(self.database)) as db:
            return [tuple(row) for row in db.execute("SELECT run, answer FROM demo")]

    def command(self, name, *revision):
        """Run one command in a new Python process, outside the source directory."""
        done = subprocess.run(
            [sys.executable, "-BS", async_stock.__file__, name, self.database, *revision],
            cwd=self.folder,
            capture_output=True,
            text=True,
            timeout=20,
        )
        self.assertEqual(done.returncode, 0, done.stderr)
        return done.stdout.strip()

    async def test_cancel_after_commit_then_read(self):
        revision = async_stock.prepare(self.database)
        loop = asyncio.get_running_loop()
        committed, finished = asyncio.Event(), asyncio.Event()
        release = threading.Event()
        approve = local.approve
        calls = []

        def hold_reply(*args):
            calls.append(args)
            saved = approve(*args)
            loop.call_soon_threadsafe(committed.set)
            release.wait(10)
            loop.call_soon_threadsafe(finished.set)
            return saved

        with mock.patch.object(local, "approve", hold_reply):
            task = asyncio.create_task(async_stock.submit(self.database, revision))
            try:
                await asyncio.wait_for(committed.wait(), 10)
                task.cancel()
                with self.assertRaises(asyncio.CancelledError):
                    await asyncio.wait_for(task, 10)
                self.assertFalse(finished.is_set())  # The thread outlives the await.
            finally:
                release.set()
            await asyncio.wait_for(finished.wait(), 10)
            view = await async_stock.read(self.database, revision)

        self.assertEqual(view, {"state": "pending"})
        self.assertEqual(len(calls), 1)
        [(_, answer)] = self.jobs()
        self.assertIsNone(answer)

    def test_missing_revision_cannot_pick_up_an_unconfirmed_job(self):
        revision = async_stock.prepare(self.database)
        job = local.LocalJob(self.database, lose_reply=True)
        with closing(local.connect(self.database)) as db, self.assertRaises(Stopped):
            start(db, job, 1, revision, retry_unconfirmed=False)
        view = asyncio.run(async_stock.read(self.database, revision))
        self.assertEqual(view, {"state": "unconfirmed"})
        self.assertFalse(async_stock.pickup(self.database, revision))
        with self.assertRaises(MissingForecast):
            async_stock.pickup(self.database, None)
        [(_, answer)] = self.jobs()
        self.assertIsNone(answer)

    def test_fresh_process_handoff(self):
        revision = self.command("prepare")
        self.assertEqual(json.loads(self.command("pickup", revision)), {"saved": False})
        self.assertEqual(json.loads(self.command("read", revision)), {"state": "ready"})
        self.assertEqual(self.jobs(), [])

        pending = {"state": "pending"}
        self.assertEqual(json.loads(self.command("approve", revision)), pending)
        self.assertEqual(json.loads(self.command("read", revision)), pending)
        self.assertEqual(json.loads(self.command("pickup", revision)), {"saved": True})
        view = json.loads(self.command("read", revision))
        answer = {"trials": 100_000, "stockouts": 49_415, "totalShortfall": 1_319_085}
        self.assertEqual(view, {"state": "succeeded", "result": answer})
        saved = self.jobs()
        self.assertEqual(json.loads(saved[0][1]), view["result"])

        self.assertEqual(json.loads(self.command("pickup", revision)), {"saved": False})
        self.assertEqual(json.loads(self.command("approve", revision)), view)
        self.assertEqual(self.jobs(), saved)


if __name__ == "__main__":
    unittest.main()
