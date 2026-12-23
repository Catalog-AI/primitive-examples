"""The original status URL still works when the worker starts after API shutdown."""

import asyncio
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from httpx import ASGITransport, AsyncClient

from forecasts import connect, record_stock, refresh, start

from . import local
from .app import create_app


class ForecastTest(unittest.IsolatedAsyncioTestCase):
    async def test_late_pickup(self):
        with tempfile.TemporaryDirectory() as folder:
            database = Path(folder) / "demo.sqlite"
            local.init(database)
            with closing(connect(database)) as db:
                revision = db.execute("SELECT revision FROM stock").fetchone()[0]

            def client():
                app = create_app(database, revision, "reader", "approve")
                return AsyncClient(
                    transport=ASGITransport(app=app), base_url="http://demo"
                )

            path = "/forecasts/" + revision
            async with client() as api:
                self.assertEqual((await api.get(path)).status_code, 401)
                api.headers["Authorization"] = "Bearer reader"
                self.assertEqual((await api.post(path)).status_code, 403)
                response = await api.post(path, headers={"X-Approve": "approve"})
                self.assertEqual(response.status_code, 202)
                location = response.headers["Location"]
                self.assertEqual(location, path)
                self.assertEqual(response.headers["Retry-After"], "5")
                self.assertEqual((await api.get(location)).json()["state"], "pending")

            # No app or request callback is running when pickup happens.
            await asyncio.to_thread(local.work, database)
            async with client() as api:
                api.headers["Authorization"] = "Bearer reader"
                data = (await api.get(location)).json()
                self.assertEqual(data["state"], "succeeded")
                self.assertEqual(
                    data["result"],
                    {"trials": 100000, "stockouts": 49415, "totalShortfall": 1319085},
                )
                with closing(connect(database)) as db:
                    record_stock(db, 2, 1, 300, local.TARGET)
                self.assertEqual((await api.get(location)).status_code, 404)

    async def test_background_pickup_only_runs_the_approved_revision(self):
        with tempfile.TemporaryDirectory() as folder:
            database = Path(folder) / "demo.sqlite"
            local.init(database)
            with closing(connect(database)) as db:
                revision = db.execute("SELECT revision FROM stock").fetchone()[0]
                # An older waiting request belongs to another shop.
                other = record_stock(db, 2, 2, 50, local.TARGET)
                start(db, local.LocalJob(database), 2, other)

            app = create_app(database, revision, "read", "approve", background=True)
            path = "/forecasts/" + revision
            async with AsyncClient(
                transport=ASGITransport(app=app),
                base_url="http://demo",
                headers={"Authorization": "Bearer read"},
            ) as api:
                self.assertEqual((await api.post(path)).status_code, 403)
                self.assertEqual((await api.get(path)).json()["state"], "ready")
                response = await api.post(path, headers={"X-Approve": "approve"})
                self.assertEqual(response.status_code, 202)
                self.assertEqual(response.json()["state"], "pending")
                # HTTPX's ASGI transport waits for the response callback to finish.
                saved = await api.get(response.headers["Location"])
                self.assertEqual(saved.json()["state"], "succeeded")
                self.assertEqual(saved.json()["result"]["stockouts"], 49415)

            with closing(connect(database)) as db:
                self.assertEqual(
                    refresh(db, local.LocalJob(database), 2, other)["state"], "pending"
                )
