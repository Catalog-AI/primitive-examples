"""Run from python/ with unittest. Only in-process ASGI and a local worker."""

import json
import subprocess
import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI, WebSocketDisconnect
from fastapi.testclient import TestClient
from first_worker import local
from forecast_events import events, socket_status
from forecast_routes import forecast_routes
from forecasts import connect, record_stock
from httpx2 import Headers

ORIGIN = "https://shop.example"


class ForecastSocket(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "shop #1.sqlite"
        self.first = local.init(self.path)
        self.second = self.record(owner=1, item=2, units=120)
        self.sessions = {"buyer": 1}
        self.lookups = 0
        self.fault = None

        async def session(socket):
            self.lookups += 1
            if self.fault:
                raise self.fault
            return self.sessions.get(socket.cookies.get("session"))

        app = FastAPI()
        app.include_router(
            forecast_routes(
                self.path,
                local.LocalJob(self.path),
                reader=lambda: 1,
                approver=lambda: 1,
            )
        )
        app.include_router(
            socket_status.forecast_socket(self.path, origin=ORIGIN, session=session)
        )
        app.include_router(events.forecast_events(self.path, reader=lambda: 1))
        self.client = TestClient(app, headers={"Cookie": "session=buyer"})
        self.addCleanup(self.client.close)

    def record(self, *, owner, item, units):
        with closing(connect(self.path)) as db:
            return record_stock(db, owner, item, units, local.TARGET)

    def runs(self):
        with closing(connect(self.path)) as db:
            rows = db.execute("SELECT key, run FROM demo ORDER BY key")
            return [tuple(row) for row in rows]

    def open(self, headers=None, query=""):
        headers = {"Origin": ORIGIN} if headers is None else headers
        return self.client.websocket_connect(
            "/forecasts/socket" + query, headers=headers
        )

    def ask(self, socket, revision):
        socket.send_text(revision)
        return socket.receive_json()

    def assert_closed(self, socket, code):
        with self.assertRaises(WebSocketDisconnect) as closed:
            socket.receive_json()
        self.assertEqual((closed.exception.code, closed.exception.reason), (code, ""))

    def assert_refused(self, code, headers=None):
        with self.assertRaises(WebSocketDisconnect) as refused:
            with self.open(headers):
                self.fail("Accepted")
        self.assertEqual((refused.exception.code, refused.exception.reason), (code, ""))

    def worker(self, revision):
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
                revision,
            ],
            check=True,
            timeout=15,
        )

    def test_change_orders_then_reopen_after_the_worker_finishes(self):
        for revision in (self.first, self.second):
            receipt = self.client.post(f"/forecasts/{revision}")
            self.assertEqual(receipt.status_code, 202)
        submitted = self.runs()
        self.assertEqual(len(submitted), 2)
        first = {"revision": self.first, "state": "pending", "stock": 300}
        second = {"revision": self.second, "state": "pending", "stock": 120}
        with self.open() as socket:
            self.assertEqual(self.ask(socket, self.first), first)
            self.assertEqual(self.ask(socket, self.second), second)
            self.assertEqual(self.ask(socket, self.first), first)

        self.worker(self.first)
        saved = self.path.read_bytes()
        with self.open() as socket:
            self.assertEqual(
                self.ask(socket, self.first),
                {
                    "revision": self.first,
                    "state": "succeeded",
                    "stock": 300,
                    "result": {
                        "trials": 100000,
                        "stockouts": 49415,
                        "totalShortfall": 1319085,
                    },
                },
            )
            self.assertEqual(self.ask(socket, self.second), second)
        self.assertEqual(self.runs(), submitted)
        self.assertEqual(self.path.read_bytes(), saved)

    def test_one_request_three_ways_to_read_it(self):
        receipt = self.client.post(f"/forecasts/{self.first}")
        self.assertEqual(receipt.status_code, 202)
        location = receipt.headers["location"]
        submitted = self.runs()
        self.assertEqual(len(submitted), 1)

        def read_all(expected):
            response = self.client.get(location)
            self.assertEqual(response.status_code, 200)
            report = response.json()
            self.assertEqual(report["state"], expected)
            with patch.object(events, "CHECKS", 1):
                stream = self.client.get(location + "/events")
            self.assertEqual(stream.status_code, 200)
            messages = [
                json.loads(line[6:])
                for line in stream.text.splitlines()
                if line.startswith("data: ")
            ]
            self.assertEqual(messages, [report])
            with self.open() as socket:
                actual = self.ask(socket, self.first)
            self.assertEqual(actual, {"revision": self.first, **report})
            self.assertEqual(self.runs(), submitted)

        read_all("pending")
        self.worker(self.first)  # All clients have left.
        read_all("succeeded")

    def test_wrong_origins_are_refused_before_the_session_lookup(self):
        for headers in (
            {},
            {"Origin": "null"},
            {"Origin": "https://other.example"},
            {"Origin": "http://shop.example"},
            {"Origin": ORIGIN + "/"},
            Headers([("Origin", ORIGIN), ("Origin", ORIGIN)]),
        ):
            with self.subTest(headers=headers):
                self.assert_refused(1008, headers)
        self.assertEqual(self.lookups, 0)
        for origin in ("", "*", "null", "https://*", "https://shop.example/path"):
            with self.subTest(origin=origin), self.assertRaises(ValueError):
                socket_status.forecast_socket(self.path, origin=origin, session=None)

    def test_session_is_checked_for_every_read(self):
        other = self.record(owner=2, item=3, units=50)
        for sessions, revision in (
            ({}, self.first),
            ({"buyer": 2}, other),
            ({"buyer": True}, self.first),
        ):
            with self.subTest(sessions=sessions):
                self.sessions = {"buyer": 1}
                with self.open() as socket:
                    self.assertEqual(self.ask(socket, self.first)["state"], "ready")
                    self.sessions = sessions
                    socket.send_text(revision)
                    self.assert_closed(socket, 1008)
        self.sessions = {}
        self.assert_refused(1008)

    def test_malformed_and_other_owners_revisions_look_the_same(self):
        other = self.record(owner=2, item=3, units=50)
        for text in ("", "order-1", self.first + "\n", "0" * 32, other):
            with self.subTest(text=text), self.open(query="?owner=2") as socket:
                socket.send_text(text)
                self.assert_closed(socket, 1008)
        with self.open() as socket:
            socket.send_bytes(self.first.encode())
            self.assert_closed(socket, 1008)

    def test_transfer_while_waiting_ends_access(self):
        with self.open() as socket:
            self.ask(socket, self.first)
            # This write would fail if the waiting socket still held a read lock.
            self.record(owner=2, item=1, units=300)
            socket.send_text(self.first)
            self.assert_closed(socket, 1008)

    def test_unavailable_session_or_database_reveals_nothing(self):
        self.fault = RuntimeError("private detail")
        with self.assertLogs(socket_status.log, "WARNING") as logs:
            self.assert_refused(1011)
            self.fault = None
            with self.open() as socket:
                self.ask(socket, self.first)
                self.fault = RuntimeError("private detail")
                socket.send_text(self.first)
                self.assert_closed(socket, 1011)
            self.fault = None
            with self.open() as socket:
                self.path.rename(self.path.with_suffix(".moved"))
                socket.send_text(self.first)
                self.assert_closed(socket, 1011)
        self.assertEqual(len(logs.output), 3)
        self.assertNotIn("private detail", "".join(logs.output))
        self.assertFalse(self.path.exists())

    def test_idle_time_and_checks_are_bounded(self):
        with patch.object(socket_status, "IDLE", 0.01), self.open() as socket:
            self.assert_closed(socket, 1000)
        with patch.object(socket_status, "CHECKS", 2), self.open() as socket:
            for revision in (self.first, self.second):
                self.assertEqual(self.ask(socket, revision)["revision"], revision)
            self.assert_closed(socket, 1000)


if __name__ == "__main__":
    unittest.main()
