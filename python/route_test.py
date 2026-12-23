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

        self.routes = forecast_routes(
            self.db, self.service.api, reader=reader, approver=approver
        )
        app = FastAPI()
        app.include_router(self.routes)
        self.client = self.client_for(app)
        transport = patch("http.client.HTTPSConnection", self.service.connection)
        transport.start()
        self.addCleanup(transport.stop)

    def client_for(self, app, root_path=""):
        client = AsyncClient(
            transport=ASGITransport(app=app, root_path=root_path), base_url="http://fixture"
        )
        self.addAsyncCleanup(client.aclose)
        return client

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

    async def test_one_post_then_get_location_until_success(self):
        self.service.detail["status"] = "retry_wait"
        accepted = await self.client.post(
            self.path + "?next=https://attacker.example/&owner=10",
            headers={
                "Host": "attacker.example",
                "X-Forwarded-Host": "attacker.example",
                "X-Forwarded-Proto": "https",
                "X-Forwarded-Prefix": "/attacker",
            },
        )
        self.assertEqual(accepted.status_code, 202)
        self.assertEqual(accepted.json(), {"state": "pending", "stock": 300})
        self.assertEqual(accepted.headers["location"], self.path)
        self.assertEqual(accepted.headers["retry-after"], "5")

        pending = await self.client.get(accepted.headers["location"])
        self.assertEqual(pending.status_code, 200)
        self.assertEqual(pending.json(), accepted.json())
        self.assertEqual(pending.headers["retry-after"], "5")
        self.assertNotIn("location", pending.headers)

        self.service.detail["status"] = "succeeded"
        result = await self.client.get(accepted.headers["location"])
        self.assertEqual(result.status_code, 200)
        self.assertEqual(
            result.json(), {"state": "succeeded", "stock": 300, "result": ANSWER}
        )
        self.assertNotIn("retry-after", result.headers)
        self.assertNotIn("location", result.headers)
        self.assertEqual(len(self.service.requests), 1)
        for response in (accepted, pending, result):
            self.assertIn("no-store", response.headers["cache-control"])

    async def test_location_keeps_mounts_and_prefixes(self):
        self.service.detail["status"] = "retry_wait"
        inner = FastAPI()
        inner.include_router(self.routes, prefix="/v1")
        mounted = FastAPI()
        mounted.mount("/shop one", inner)
        proxied = FastAPI()
        proxied.include_router(self.routes)
        for app, root, sent, public in (
            (mounted, "", "/shop%20one/v1", "/shop%20one/v1"),
            (proxied, "/api", "", "/api"),
            (mounted, "/api", "/api/shop%20one/v1", "/api/shop%20one/v1"),
        ):
            with self.subTest(public=public):
                client = self.client_for(app, root)
                accepted = await client.post(sent + self.path)
                self.assertEqual(accepted.status_code, 202)
                self.assertEqual(accepted.headers["location"], public + self.path)
                status = await client.get(accepted.headers["location"])
                self.assertEqual(status.status_code, 200)
                self.assertEqual(status.json()["state"], "pending")
        self.assertEqual(len(self.service.requests), 1)

    async def test_only_pending_replies_suggest_polling(self):
        async def check(method, code):
            reply = await method(self.path)
            self.assertEqual(reply.status_code, code)
            self.assertNotIn("location", reply.headers)
            self.assertNotIn("retry-after", reply.headers)

        get, post = self.client.get, self.client.post
        await check(get, 200)  # Ready.
        self.allowed = False
        await check(post, 403)
        self.allowed = True
        for owner, code in ((None, 401), (10, 404)):
            self.owner = owner
            await check(get, code)
            await check(post, code)
        self.assertFalse(self.service.calls)

        self.owner = 9
        self.service.usage["availableSeconds"] = 0
        await check(post, 409)  # No budget, so nothing was sent.
        self.assertFalse(self.service.requests)
        self.service.usage["availableSeconds"] = 360
        self.service.drop = True
        await check(post, 409)  # Lost receipt.
        await check(get, 200)  # Unconfirmed.
        self.assertEqual(len(self.service.requests), 1)

        self.assertEqual((await post(self.path)).status_code, 202)
        self.service.detail["status"] = "unknown"
        await check(get, 409)
        self.service.detail["status"] = "timed_out"
        await check(get, 200)  # Terminal.
        await check(post, 200)
        self.assertEqual(len(self.service.requests), 2)
        self.assertEqual(len(self.service.accepted), 1)

    async def test_openapi_documents_accepted_reply(self):
        schema = (await self.client.get("/openapi.json")).json()
        route = schema["paths"]["/forecasts/{revision}"]
        accepted = route["post"]["responses"]["202"]
        self.assertEqual(set(accepted["headers"]), {"Location", "Retry-After"})
        self.assertIn("Do not POST again", accepted["description"])
        self.assertNotIn("202", route["get"]["responses"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
