"""Optional ASGI tests with FastAPI and HTTPX. No server or network connection."""

import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI, HTTPException
from forecast_routes import forecast_routes
from forecasts import connect, initialize, record_stock
from httpx import ASGITransport, AsyncClient
from test_forecasts import ANSWER, RUN, TARGET, Fixture


class Routes(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.db = Path(directory.name) / "shop.db"
        with closing(connect(self.db)) as db:
            initialize(db)
            revision = record_stock(db, 9, 37, 300, TARGET)
        self.path = "/forecasts/" + revision
        self.service = Fixture()
        self.owner, self.allowed = 9, True

        # Test doubles only. The installed application supplies real session,
        # ownership, request origin, CSRF and spending controls.
        def reader():
            if self.owner is None:
                raise HTTPException(401)
            return self.owner

        def approver():
            owner = reader()
            if not self.allowed:
                raise HTTPException(403)
            return owner

        app = FastAPI()
        app.include_router(
            forecast_routes(self.db, self.service.api, reader=reader, approver=approver)
        )
        self.client = AsyncClient(
            transport=ASGITransport(app=app), base_url="http://fixture"
        )
        self.addAsyncCleanup(self.client.aclose)
        transport = patch("http.client.HTTPSConnection", self.service.connection)
        transport.start()
        self.addCleanup(transport.stop)

    async def test_access_precedes_api_calls(self):
        self.owner = None
        self.assertEqual((await self.client.get(self.path)).status_code, 401)
        self.assertEqual((await self.client.post(self.path)).status_code, 401)
        self.owner = 10
        for method in (self.client.post, self.client.get):
            result = await method(self.path + "?owner=9")
            self.assertEqual(result.status_code, 404)
            self.assertIn("no-store", result.headers["cache-control"])
        self.owner, self.allowed = 9, False
        self.assertEqual((await self.client.post(self.path)).status_code, 403)
        self.assertEqual((await self.client.get(self.path)).json()["state"], "ready")
        self.assertFalse(self.service.calls)

    async def test_only_explicit_retry_can_recover_a_lost_receipt(self):
        self.service.drop = True
        first = await self.client.post(
            self.path, json={"run_id": "ignored", "stock": 0}
        )
        self.assertEqual(first.status_code, 409)
        self.assertEqual(
            (await self.client.get(self.path)).json()["state"], "unconfirmed"
        )
        self.assertEqual(len(self.service.requests), 1)
        accepted = await self.client.post(self.path)
        self.assertEqual(accepted.status_code, 202)
        self.assertEqual(accepted.json(), {"state": "pending", "stock": 300})
        result = await self.client.get(self.path)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(
            result.json(), {"state": "succeeded", "stock": 300, "result": ANSWER}
        )
        self.assertEqual(len(self.service.accepted), 1)
        for response in (first, accepted, result):
            self.assertIn("no-store", response.headers["cache-control"])
            self.assertNotIn(RUN, response.text)
            self.assertNotIn(self.service.key, response.text)
        self.owner = 10
        self.assertEqual((await self.client.get(self.path)).status_code, 404)


if __name__ == "__main__":
    unittest.main(verbosity=2)
