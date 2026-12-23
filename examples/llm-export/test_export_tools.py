"""Run with python3 -I test_export_tools.py. Uses only this checkout and temporary data."""

import hashlib
import inspect
import json
import os
import pathlib
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


HERE = pathlib.Path(__file__).resolve().parent
TOOLS = HERE / "export_tools.py"
KEY = "llm-2026-11"


def load_tools():
    # Like LLM 0.38's --functions loader, supply no __file__ and find public callables.
    namespace = {}
    exec(TOOLS.read_text(encoding="utf-8"), namespace)
    return {name: fn for name, fn in namespace.items() if callable(fn) and not name.startswith("_")}


class ExportTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix="llm export ")
        self.addCleanup(tmp.cleanup)
        self.root = pathlib.Path(tmp.name) / "first-export"
        subprocess.run(
            ["node", HERE.parent / "first-worker.mjs", "--init"],
            cwd=tmp.name, check=True, stdout=subprocess.DEVNULL,
        )
        self.db = self.root / "first-export.sqlite"
        self.csv = self.root / f"{KEY}.csv"
        scope = patch.dict(
            os.environ, PRIMITIVE_EXPORT_DIR=str(self.root), PRIMITIVE_EXPORT_MONTH="2026-11"
        )
        scope.start()
        self.addCleanup(scope.stop)

    def worker(self, *args):
        return json.loads(subprocess.check_output(["node", "worker.mjs", *args], cwd=self.root))

    def save(self):
        return subprocess.run([sys.executable, "-I", TOOLS, "save"], capture_output=True)

    def test_registration_and_recovery(self):
        tools = load_tools()
        self.assertEqual(set(tools), {"request_monthly_csv", "monthly_csv_status"})
        for tool in tools.values():
            self.assertTrue(tool.__doc__)
            self.assertFalse(inspect.signature(tool).parameters)
        with self.assertRaises(RuntimeError):
            tools["monthly_csv_status"]()
        self.assertFalse(self.db.exists())

        tools["request_monthly_csv"]()  # Simulate losing the reply.
        pending = load_tools()["monthly_csv_status"]()
        self.assertEqual(pending, {"id": KEY, "month": "2026-11", "status": "pending"})
        self.assertEqual(tools["request_monthly_csv"](), pending)
        self.assertNotEqual(self.save().returncode, 0)
        self.assertFalse(self.csv.exists())

        done = self.worker("work", KEY)
        self.assertEqual(load_tools()["monthly_csv_status"](), done)
        self.assertEqual(load_tools()["request_monthly_csv"](), done)
        self.assertEqual(set(done), {"id", "month", "status", "rows", "bytes", "sha256"})
        self.assertEqual(done["status"], "succeeded")
        self.assertEqual(done["rows"], 100_000)
        self.assertEqual(json.loads(self.save().stdout), done)
        data = self.csv.read_bytes()
        self.assertEqual(data.count(b"\n"), 100_001)
        self.assertEqual(len(data), done["bytes"])
        self.assertEqual(hashlib.sha256(data).hexdigest(), done["sha256"])
        self.csv.write_text("keep this file")
        self.assertNotEqual(self.save().returncode, 0)
        self.assertEqual(self.csv.read_text(), "keep this file")

        db = sqlite3.connect(self.db)
        self.addCleanup(db.close)
        self.assertEqual(db.execute("SELECT COUNT(*) FROM exports").fetchone(), (1,))
        self.csv.unlink()
        db.execute("UPDATE exports SET sha256 = ?", ("0" * 64,))
        db.commit()
        self.assertIn(b"does not match", self.save().stderr)
        self.assertFalse(self.csv.exists())

    def test_requires_an_explicit_scope_and_the_expected_worker(self):
        for override in ({"PRIMITIVE_EXPORT_DIR": "."}, {"PRIMITIVE_EXPORT_MONTH": "2026-13"}):
            with patch.dict(os.environ, override), self.assertRaises(ValueError):
                load_tools()["request_monthly_csv"]()
        (self.root / "worker.mjs").write_text("// replaced")
        with self.assertRaises(ValueError):
            load_tools()["request_monthly_csv"]()
        self.assertFalse(self.db.exists())

    def test_other_month_under_the_same_id(self):
        saved = self.worker("request", KEY, "2026-10")
        with self.assertRaises(RuntimeError):
            load_tools()["request_monthly_csv"]()
        with self.assertRaises(ValueError):
            load_tools()["monthly_csv_status"]()
        self.assertEqual(saved, self.worker("status", KEY))
        self.assertFalse(self.csv.exists())


if __name__ == "__main__":
    unittest.main()
