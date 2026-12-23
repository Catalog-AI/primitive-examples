"""Run from python/ with the two test dependencies listed in the README."""

import hashlib
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from first_worker import local
from forecasts import connect, record_stock, start

SCRIPT = Path(__file__).with_name("forecast_pdf.py").resolve()


class ReceiptTest(unittest.TestCase):
    def setUp(self):
        self.folder = Path(self.enterContext(tempfile.TemporaryDirectory()))
        path = self.folder / "first-worker.sqlite"
        local.init(path)
        self.db = connect(path)
        self.addCleanup(self.db.close)
        self.db.execute("CREATE TABLE demo_session AS SELECT revision FROM stock")
        revision = self.db.execute("SELECT revision FROM demo_session").fetchone()[0]
        start(self.db, local.LocalJob(path), 1, revision)

    def invoke(self, *args, code=0):
        process = subprocess.run(
            [sys.executable, "-B", *args],
            cwd=self.folder,
            env={**os.environ, "PYTHONPATH": str(SCRIPT.parents[1])},
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        self.assertEqual(process.returncode, code, process.stderr)
        return process.stderr if code else process.stdout

    def test_exit_after_commit_then_save_without_renderer(self):
        from pypdf import PdfReader

        self.invoke(
            "-c",
            "import os, forecast_pdf.forecast_pdf as pdf; "
            "pdf.document(build=True); os._exit(73)",
            code=73,
        )
        (row,) = self.db.execute("SELECT sha256, pdf FROM forecast_pdf")
        self.assertIn(row["sha256"], self.invoke("-S", SCRIPT, "save"))
        file = self.folder / "stock-risk.pdf"
        self.assertEqual(file.read_bytes(), row["pdf"])
        self.assertEqual(hashlib.sha256(file.read_bytes()).hexdigest(), row["sha256"])
        (page,) = PdfReader(file).pages
        text = page.extract_text()
        for field in ("300 units", "49.415%", "100,000", "49,415", "1,319,085"):
            self.assertIn(field, text)

        self.assertIn(row["sha256"], self.invoke(SCRIPT, "build"))
        self.assertIn("existing", self.invoke("-S", SCRIPT, "save", code=1))
        error = self.invoke(
            "-c",
            "import forecast_pdf.forecast_pdf as pdf; "
            "pdf.render = lambda _: b'changed'; pdf.document(build=True)",
            code=1,
        )
        self.assertIn("Conflict", error)
        self.assertEqual(
            [row], list(self.db.execute("SELECT sha256, pdf FROM forecast_pdf"))
        )
        self.assertEqual(self.db.execute("SELECT count(*) FROM demo").fetchone()[0], 1)

    def test_shop_py_exports_only_the_finished_revision(self):
        self.db.execute("DROP TABLE demo_session")
        path = self.folder / "first-worker.sqlite"
        revision = self.db.execute("SELECT revision FROM stock").fetchone()[0]
        args = ("--revision", revision)
        self.assertIn("--revision", self.invoke("-S", SCRIPT, "build", code=1))
        self.assertIn("status", self.invoke("-S", SCRIPT, "build", *args, code=1))
        self.assertIsNone(self.db.execute("SELECT answer FROM demo").fetchone()[0])

        local.work(path, revision)
        local.status(path, revision)
        stored = self.invoke(SCRIPT, "build", *args)
        saved = self.invoke("-S", SCRIPT, "save", *args)
        file = self.folder / "stock-risk.pdf"
        digest = hashlib.sha256(file.read_bytes()).hexdigest()
        self.assertIn(digest, stored)
        self.assertIn(digest, saved)

        replacement = record_stock(self.db, 1, 1, 350, local.TARGET)
        local.approve(path, replacement)
        for action in ("build", "save"):
            error = self.invoke("-S", SCRIPT, action, *args, code=1)
            self.assertIn("current shop", error)
        self.assertEqual(local.status(path, replacement)["state"], "pending")
        self.assertEqual(hashlib.sha256(file.read_bytes()).hexdigest(), digest)

    def test_revision_must_match_session_and_local_receipt(self):
        self.invoke(SCRIPT, "build")
        revision = self.db.execute("SELECT revision FROM stock").fetchone()[0]
        args = ("--revision", revision)
        self.db.execute("UPDATE demo_session SET revision='other'")
        self.assertIn("session", self.invoke("-S", SCRIPT, "save", *args, code=1))
        self.db.execute("DROP TABLE demo_session")
        self.db.execute("UPDATE demo SET run='other'")
        for action in ("build", "save"):
            error = self.invoke("-S", SCRIPT, action, *args, code=1)
            self.assertIn("receipt", error)
        self.assertFalse((self.folder / "stock-risk.pdf").exists())

    def test_changed_bytes_or_transferred_stock_cannot_be_saved(self):
        self.invoke(SCRIPT, "build")
        original = self.db.execute("SELECT pdf FROM forecast_pdf").fetchone()[0]
        self.db.execute("UPDATE forecast_pdf SET pdf = X'00'")
        self.assertIn("Conflict", self.invoke("-S", SCRIPT, "save", code=1))
        self.db.execute("UPDATE forecast_pdf SET pdf=?", (original,))
        record_stock(self.db, 2, 1, 300, local.TARGET)
        self.assertIn("current shop", self.invoke("-S", SCRIPT, "save", code=1))
        self.assertFalse((self.folder / "stock-risk.pdf").exists())
