"""Run from python/ with unittest. Only in-process ASGI and a local worker."""

import json
import subprocess
import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from anyio import to_thread
from fastapi import FastAPI, HTTPException
from first_worker import local
from forecast_events import events
from forecast_routes import forecast_routes
from forecasts import connect, record_stock, refresh
from httpx2 import ASGITransport, AsyncClient


def messages(response):
    return [
        json.loads(line.removeprefix("data: "))
        for line in response.text.splitlines()
        if line.startswith("data: ")
    ]


class ForecastEvents(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "shop #1.sqlite"
        self.revision = local.init(self.path)
        self.location = f"/forecasts/{self.revision}"
        self.url = self.location + "/events"
        self.owner = 1
        self.job = local.LocalJob(self.path)
        self.pending = {"Last-Event-ID": self.revision + ".pending"}

    def client(self):
        def reader():
            if self.owner is None:
                raise HTTPException(401)
            return self.owner

        def approver():
            if reader() != 1:
                raise HTTPException(403)
            return 1

        app = FastAPI()
        app.include_router(
            forecast_routes(self.path, self.job, reader=reader, approver=approver)
        )
        app.include_router(events.forecast_events(self.path, reader=reader))
        return AsyncClient(transport=ASGITransport(app=app), base_url="http://shop")

    async def test_worker_finishes_while_disconnected(self):
        async with self.client() as client:
            receipt = await client.post(self.location)
            self.assertEqual(receipt.status_code, 202)
            self.assertEqual(receipt.headers["location"], self.location)
            with patch.object(events, "CHECKS", 1):
                first = await client.get(self.url)
            self.assertTrue(
                first.headers["content-type"].startswith("text/event-stream")
            )
            self.assertIn("no-store", first.headers["cache-control"])
            self.assertIn("id: " + self.pending["Last-Event-ID"], first.text)
            self.assertEqual(messages(first), [{"state": "pending", "stock": 300}])

        await to_thread.run_sync(self.worker)
        saved = self.path.read_bytes()
        async with self.client() as client:
            final = await client.get(self.url, headers=self.pending)
            self.assertEqual(
                messages(final),
                [
                    {
                        "state": "succeeded",
                        "stock": 300,
                        "result": {
                            "trials": 100000,
                            "stockouts": 49415,
                            "totalShortfall": 1319085,
                        },
                    }
                ],
            )
            done = {"Last-Event-ID": self.revision + ".succeeded"}
            self.assertIn("id: " + done["Last-Event-ID"], final.text)
            self.assertNotIn("run_", final.text)
            resumed = await client.get(self.url, headers=done)
            self.assertEqual((resumed.status_code, resumed.content), (204, b""))
            self.assertEqual(messages(await client.get(self.url)), messages(final))
            self.owner = 2
            other = await client.get(self.url + "?owner=1", headers=done)
            self.assertEqual(other.status_code, 404)
        self.assertEqual(self.path.read_bytes(), saved)

    def worker(self):
        subprocess.run(
            [
                sys.executable,
                "-BS",
                "-c",
                (
                    "import sys\nfrom first_worker import local\n"
                    "local.work(*sys.argv[1:])\nlocal.status(*sys.argv[1:])"
                ),
                self.path,
                self.revision,
            ],
            check=True,
            timeout=15,
        )

    async def test_reader_releases_snapshot_before_worker_saves(self):
        async def reader():
            with closing(connect(self.path)) as db:
                db.execute("BEGIN")
                row = db.execute(
                    "SELECT owner FROM stock WHERE owner=?", (self.owner,)
                ).fetchone()
                yield row["owner"]

        async def finish(_):
            # The worker saved its answer but stopped before updating the forecast.
            saved = await to_thread.run_sync(local.work, self.path, self.revision)
            self.assertEqual(saved["stockouts"], 49415)
            await to_thread.run_sync(self.worker)

        local.approve(self.path, self.revision)
        app = FastAPI()
        app.include_router(events.forecast_events(self.path, reader=reader))
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://shop") as client:
            with patch.object(events, "sleep", finish):
                response = await client.get(self.url, headers=self.pending)
        self.assertEqual([m["state"] for m in messages(response)], ["succeeded"])

    async def test_transfer_ends_a_pending_stream(self):
        async def transfer(_):
            with closing(connect(self.path)) as db:
                record_stock(db, 2, 1, 300, local.TARGET)

        local.approve(self.path, self.revision)
        async with self.client() as client:
            with patch.object(events, "sleep", transfer):
                response = await client.get(self.url, headers=self.pending)
            self.assertEqual(response.status_code, 200)
            self.assertFalse(messages(response))
            for self.owner in (1, 2):
                self.assertEqual((await client.get(self.url)).status_code, 404)

    async def test_unconfirmed_request_never_replays(self):
        async with self.client() as client:
            self.owner = None
            self.assertEqual((await client.get(self.url)).status_code, 401)
            self.owner = 1
            self.assertEqual((await client.get(self.url)).status_code, 409)
            self.job.lose_reply = True
            self.assertEqual((await client.post(self.location)).status_code, 409)
            saved = self.path.read_bytes()
            self.assertEqual((await client.get(self.url)).status_code, 409)
            self.assertEqual(self.path.read_bytes(), saved)

    async def test_resume_waits_for_change_and_rejects_wrong_cursors(self):
        async def fail(_):
            with (
                patch.object(self.job, "read", return_value={"status": "failed"}),
                closing(connect(self.path)) as db,
            ):
                refresh(db, self.job, 1, self.revision)

        local.approve(self.path, self.revision)
        async with self.client() as client:
            for cursor in ("other.pending", self.revision + ".succeeded"):
                response = await client.get(self.url, headers={"Last-Event-ID": cursor})
                self.assertEqual(response.status_code, 409)
            with patch.object(events, "sleep", fail):
                final = await client.get(self.url, headers=self.pending)
            self.assertEqual(messages(final), [{"state": "failed", "stock": 300}])
