"""Offline, deterministic tests. No API key, external connection or sleep."""

import json
import secrets
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from forecasts import connect, current, initialize, record_stock, refresh, start
from inventory_api import Inventory, Stopped, Target

TARGET = Target("ws_" + "1" * 32, "prj_" + "2" * 32, "ver_" + "3" * 32)
RUN = "run_" + "4" * 32
ANSWER = {"trials": 100000, "stockouts": 49415, "totalShortfall": 1319085}


class Fixture:
    def __init__(self):
        self.key = secrets.token_hex(24)
        self.api = Inventory(TARGET, self.key)
        self.me = {
            "workspaceId": TARGET.workspace,
            "projectId": TARGET.project,
            "environment": "development",
            "scopes": ["read", "run"],
        }
        self.settings = {"timeoutSeconds": 120, "maxAttempts": 2}
        self.job = {
            "name": "inventory",
            "activeVersionId": TARGET.version,
            "versions": [dict(id=TARGET.version, active=True, **self.settings)],
        }
        self.quote = {
            "reservedSeconds": 360,
            "microUsdPerSecond": 100,
            "maxCreditMicroUsd": 36000,
        }
        self.usage = {
            "currency": "USD",
            "remainingProjectSeconds": 360,
            "availableSeconds": 360,
            "microUsdPerSecond": 100,
        }
        self.receipt = {
            "id": RUN,
            "job": "inventory",
            "versionId": TARGET.version,
            "status": "queued",
        }
        self.detail = {**self.receipt, "status": "succeeded", "output": ANSWER}
        self.calls, self.requests, self.accepted = [], [], set()
        self.lock = threading.Lock()
        self.on_call = None
        self.drop = False
        self.length = None

    def connection(self, host, timeout):
        if host != "primitivesystems.dev" or not 0 < timeout <= 10:
            raise AssertionError("Unexpected host or timeout")
        fixture = self

        class FakeConnection:
            def request(self, method, path, body, headers):
                if headers["Authorization"] != "Bearer " + fixture.key:
                    raise AssertionError("Bad server key")
                self.args = method, path, json.loads(body) if body else None, headers

            def getresponse(self):
                self.status, self.payload = fixture.exchange(*self.args)
                return self

            def getheader(self, name, default=None):
                if name == "Content-Length":
                    return fixture.length
                return (
                    "application/json; charset=utf-8"
                    if name == "Content-Type"
                    else default
                )

            def read(self, limit):
                return json.dumps(self.payload).encode()[:limit]

            def close(self):
                pass

        return FakeConnection()

    def exchange(self, method, path, body, headers):
        self.calls.append((method, path))
        if self.on_call:
            self.on_call(path)
        if method == "GET":
            return 200, {
                "/v1/me": self.me,
                "/v1/jobs": {"items": [self.job]},
                "/v1/usage": self.usage,
                "/v1/runs/" + RUN: self.detail,
            }[path]
        if method == "POST" and path == "/v1/estimates" and body == self.settings:
            return 200, self.quote
        if method != "POST" or path != "/v1/jobs/inventory/runs":
            raise AssertionError("Unexpected request")
        with self.lock:
            request = (headers["Idempotency-Key"], json.dumps(body, sort_keys=True))
            self.requests.append(request)
            if request not in self.accepted:
                if self.usage["availableSeconds"] < 360:
                    return 402, {}
                self.accepted.add(request)
                self.usage["availableSeconds"] -= 360
            if self.drop:
                self.drop = False
                raise ConnectionResetError("Synthetic lost reply")
            return 202, self.receipt


class ForecastTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "store.db"
        self.db = connect(self.path)
        self.addCleanup(self.db.close)
        initialize(self.db)
        self.service = Fixture()
        self.api = self.service.api
        self.rev = record_stock(self.db, 9, 37, 300, TARGET)
        transport = patch("http.client.HTTPSConnection", self.service.connection)
        transport.start()
        self.addCleanup(transport.stop)

    def test_restart_with_no_credit_left_recovers_same_run(self):
        self.service.drop = True
        with self.assertRaises(Stopped):
            start(self.db, self.api, 9, self.rev)
        self.db.close()
        with closing(connect(self.path)) as db:
            self.assertFalse(self.api.estimate()["available"])
            self.assertEqual(refresh(db, self.api, 9, self.rev)["state"], "unconfirmed")
            self.assertEqual(len(self.service.requests), 1)
            self.assertEqual(start(db, self.api, 9, self.rev)["state"], "pending")
            first, second = self.service.requests
            self.assertEqual(first, second)
            self.assertEqual(len(self.service.accepted), 1)
            self.assertEqual(
                json.loads(first[1]),
                {"input": {"seed": 41, "stock": 300, "trials": 100000}},
            )
        with closing(connect(self.path)) as db:
            self.service.detail["status"] = "retry_wait"
            self.assertEqual(refresh(db, self.api, 9, self.rev)["state"], "pending")
            self.service.detail["status"] = "succeeded"
            expected = {"state": "succeeded", "stock": 300, "result": ANSWER}
            self.assertEqual(refresh(db, self.api, 9, self.rev), expected)
            self.service.calls.clear()
            self.assertEqual(current(db, 9, self.rev), expected)
            self.assertEqual(start(db, self.api, 9, self.rev), expected)
            self.assertEqual(refresh(db, self.api, 9, self.rev), expected)
            self.assertFalse(self.service.calls)
        self.assertNotIn(self.service.key.encode(), self.path.read_bytes())

    def test_two_requests_share_one_operation(self):
        barrier = threading.Barrier(2, timeout=5)
        self.service.on_call = lambda path: (
            barrier.wait() if path.endswith("/runs") else None
        )

        def click(_):
            with closing(connect(self.path)) as db:
                return start(db, self.api, 9, self.rev)

        with ThreadPoolExecutor(max_workers=2) as pool:
            answers = list(pool.map(click, range(2)))
        self.assertEqual(answers[0], answers[1])
        self.assertEqual(len(self.service.requests), 2)
        self.assertEqual(len(self.service.accepted), 1)
        self.assertEqual(
            self.db.execute("SELECT run FROM forecasts").fetchone()[0], RUN
        )

    def test_owner_and_scope_checked_before_sending(self):
        other = Inventory(
            Target(TARGET.workspace, "prj_" + "e" * 32, TARGET.version),
            self.service.key,
        )
        for method in (start, refresh):
            for owner in (10, True, "9"):
                with self.assertRaises(Stopped):
                    method(self.db, self.api, owner, self.rev)
            with self.assertRaises(Stopped):
                method(self.db, other, 9, self.rev)
        self.assertFalse(self.service.calls)

    def test_unchanged_quantity_is_not_an_unchanged_revision(self):
        start(self.db, self.api, 9, self.rev)

        def replace_stock(path):
            if path.startswith("/v1/runs/"):
                with closing(connect(self.path)) as db:
                    record_stock(db, 9, 37, 250, TARGET)
                    self.new_rev = record_stock(db, 9, 37, 300, TARGET)

        self.service.on_call = replace_stock
        with self.assertRaises(Stopped):
            refresh(self.db, self.api, 9, self.rev)
        self.assertEqual(
            current(self.db, 9, self.new_rev), {"state": "ready", "stock": 300}
        )
        self.assertFalse(
            self.db.execute(
                "SELECT 1 FROM forecasts WHERE answer IS NOT NULL"
            ).fetchone()
        )

    def test_transfer_with_submission_in_flight_preserves_private_receipt(self):
        def transfer(path):
            if path.endswith("/runs"):
                with closing(connect(self.path)) as db:
                    self.new_rev = record_stock(db, 15, 37, 300, TARGET)

        self.service.on_call = transfer
        with self.assertRaises(Stopped):
            start(self.db, self.api, 9, self.rev)
        old = self.db.execute(
            "SELECT run FROM forecasts WHERE revision=?", (self.rev,)
        ).fetchone()
        self.assertEqual(old["run"], RUN)
        self.assertEqual(current(self.db, 15, self.new_rev)["state"], "ready")
        for owner in (9, 15):
            with self.assertRaises(Stopped):
                current(self.db, owner, self.rev)
        self.assertEqual(len(self.service.requests), 1)

    def test_failed_preflight_never_sends(self):
        for obj, field, value in (
            (self.service.me, "workspaceId", TARGET.project),
            (self.service.me, "projectId", "prj_" + "f" * 32),
            (self.service.me, "environment", "production"),
            (self.service.me, "scopes", ["read", "run", "deploy"]),
            (self.service.me, "scopes", ["read"]),
            (self.service.job, "activeVersionId", None),
            (self.service.job["versions"][0], "timeoutSeconds", 1800),
            (self.service.job["versions"][0], "maxAttempts", 3),
            (self.service.quote, "reservedSeconds", 120),
            (self.service.quote, "microUsdPerSecond", 101),
            (self.service.quote, "maxCreditMicroUsd", 99999),
            (self.service.usage, "currency", "EUR"),
            (self.service.usage, "availableSeconds", 0),
            (self.service.usage, "remainingProjectSeconds", 359),
        ):
            with (
                self.subTest(field=field),
                patch.dict(obj, {field: value}),
                self.assertRaises(Stopped),
            ):
                start(self.db, self.api, 9, self.rev)
        self.assertFalse(self.service.requests)
        self.assertEqual(current(self.db, 9, self.rev)["state"], "ready")

    def test_truncated_and_oversized_replies_stop_before_submission(self):
        self.service.length = "900"
        with self.assertRaises(Stopped):
            start(self.db, self.api, 9, self.rev)
        self.service.length = None
        self.service.me["extra"] = "x" * (2 * 1024 * 1024)
        with self.assertRaises(Stopped):
            start(self.db, self.api, 9, self.rev)
        self.assertFalse(self.service.requests)

    def test_version_change_at_admission_is_not_silently_accepted(self):
        self.service.receipt["versionId"] = "ver_" + "e" * 32
        with self.assertRaises(Stopped):
            start(self.db, self.api, 9, self.rev)
        self.assertEqual(len(self.service.requests), 1)
        self.assertEqual(current(self.db, 9, self.rev)["state"], "unconfirmed")

    def test_uncertain_old_submission_stops(self):
        self.service.drop = True
        with patch("forecasts.time.time", return_value=100), self.assertRaises(Stopped):
            start(self.db, self.api, 9, self.rev)
        for now in (99, 3700, 7200):
            with (
                patch("forecasts.time.time", return_value=now),
                self.assertRaises(Stopped),
            ):
                start(self.db, self.api, 9, self.rev)
        self.assertEqual(len(self.service.requests), 1)

    def test_bad_run_and_bad_results_are_never_recorded(self):
        start(self.db, self.api, 9, self.rev)
        for field, value in (
            ("id", "run_" + "b" * 32),
            ("versionId", "ver_" + "e" * 32),
            ("job", "inventory-report"),
            ("status", "unknown"),
            ("output", None),
            ("output", {**ANSWER, "trials": 999}),
            ("output", {**ANSWER, "stockouts": True}),
            ("output", {**ANSWER, "stockouts": 0}),
            ("output", {**ANSWER, "totalShortfall": 100000000}),
            ("output", {**ANSWER, "extra": "private"}),
        ):
            with (
                self.subTest(field=field),
                patch.dict(self.service.detail, {field: value}),
            ):
                with self.assertRaises(Stopped):
                    refresh(self.db, self.api, 9, self.rev)
                self.assertEqual(current(self.db, 9, self.rev)["state"], "pending")

    def test_terminal_failure_cannot_expose_output_or_trigger_another_run(self):
        start(self.db, self.api, 9, self.rev)
        self.service.detail["status"] = "timed_out"
        self.assertEqual(
            refresh(self.db, self.api, 9, self.rev),
            {"state": "timed_out", "stock": 300},
        )
        self.service.calls.clear()
        self.assertEqual(start(self.db, self.api, 9, self.rev)["state"], "timed_out")
        self.assertFalse(self.service.calls)

    def test_http_errors_and_redirects_stop_without_leaking_the_body(self):
        for status in (302, 401, 409, 429, 502):
            with patch.object(
                self.service,
                "exchange",
                return_value=(status, {"text": self.service.key}),
            ) as rpc:
                with self.assertRaisesRegex(Stopped, f"^Jobs HTTP {status}$"):
                    start(self.db, self.api, 9, self.rev)
                rpc.assert_called_once()


if __name__ == "__main__":
    unittest.main(verbosity=2)
