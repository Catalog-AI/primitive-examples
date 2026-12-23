"""Offline checks for both notebook entry points. Python 3.11+."""

import io
import json
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import patch

import first_run
import free_export
from test_free_export import FakeService

PROJECT = "prj_" + "1" * 32
RUN = "run_" + "2" * 32
KEY = "synthetic-read-key-only"


class TimingTest(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.me = {"scopes": ["read"], "projectId": PROJECT}
        self.run_record = {
            "id": RUN,
            "status": "succeeded",
            "createdAt": "2026-01-01T01:00:00+01:00",
            "finishedAt": "2026-01-01T00:00:30Z",
            "queueMs": 1000,
            "executionMs": 80,
            "attempts": [{"exitCode": 42}, {"exitCode": 0}],
            "usage": {"usedSeconds": 12, "settledAt": "2026-01-01T00:00:31Z"},
            "costMicroUsd": 1200,
            "output": {"note": "private-result"},
        }
        self.enterContext(patch("first_run.https_send", self.send))

    def send(self, method, path, headers, body, cap):
        self.calls.append((method, path))
        self.assertEqual((method, body), ("GET", None))
        self.assertEqual(headers, {"Authorization": "Bearer " + KEY})
        self.assertEqual(cap, 2 * 1024 * 1024)
        reply = {"/v1/me": self.me, "/v1/runs/" + RUN: self.run_record}[path]
        return 200, json.dumps(reply).encode()

    def cli(self, args, expected):
        out, err = io.StringIO(), io.StringIO()
        with patch("getpass.getpass", side_effect=[PROJECT, RUN, KEY]) as prompt:
            with redirect_stdout(out), redirect_stderr(err):
                self.assertEqual(first_run.main(args), expected)
            if not args:
                prompt.assert_not_called()
        for private in (KEY, PROJECT, RUN, "private-result"):
            self.assertNotIn(private, out.getvalue() + err.getvalue())
        return out.getvalue()

    def test_offline_default_and_scope_check(self):
        self.cli([], 0)
        self.assertEqual(self.calls, [])
        for change in ({"projectId": "other"}, {"scopes": ["read", "run"]}):
            with self.subTest(change=change), patch.dict(self.me, change):
                self.assertEqual(self.cli(["--read"], 1), "")
        self.assertEqual(self.calls, [("GET", "/v1/me")] * 2)

    def test_deadline_and_settlement(self):
        receipt = json.loads(self.cli(["--read"], 0))
        self.assertEqual(self.calls, [("GET", "/v1/me"), ("GET", "/v1/runs/" + RUN)])
        self.assertEqual(receipt["elapsedMs"], 30000)
        text = first_run.describe(receipt, 30)
        self.assertIn("Delivery time unknown", text)
        self.assertIn("$0.001200", text)
        self.run_record["finishedAt"] = "2026-01-01T00:00:30.000001Z"
        self.run_record["usage"]["settledAt"] = None
        self.run_record["costMicroUsd"] = 0
        receipt = json.loads(self.cli(["--read"], 0))
        self.assertIsNone(receipt["usedSeconds"])
        self.assertIsNone(receipt["costMicroUsd"])
        text = first_run.describe(receipt, 30)
        self.assertIn("exceeded", text)
        self.assertNotIn("$", text)

    def test_no_incomplete_or_mismatched_run(self):
        for change in ({"id": "other"}, {"finishedAt": None}, {"status": "running"},
                       {"executionMs": True}, {"costMicroUsd": -1}):
            with self.subTest(change=change), patch.dict(self.run_record, change):
                self.assertEqual(self.cli(["--read"], 1), "")
        self.run_record.update(status="failed", executionMs=None)
        text = first_run.describe(json.loads(self.cli(["--read"], 0)), 60)
        self.assertIn("No successful result", text)
        self.assertIn("unavailable", text)

    def test_free_export_receipt_and_frozen_notebook(self):
        fake = FakeService(self)
        receipt = free_export.run_free_sample(fake.send, fake.waits.append, iter([0, 37.5]).__next__)
        short = first_run.describe(receipt, 30)
        path = Path(__file__).with_name("first_run.ipynb")
        cells = json.loads(path.read_text(encoding="utf-8"))["cells"]
        example = next(cell for cell in cells if cell["id"] == "frozen-example")
        self.assertEqual("".join(example["outputs"][0]["text"]), short + "\n")
        self.assertIn("exceeded", short)
        self.assertIn("Within target", first_run.describe(receipt, 40))
        receipt["tokenRevoked"] = False
        with self.assertRaises(ValueError):
            first_run.describe(receipt, 30)


if __name__ == "__main__":
    unittest.main()
