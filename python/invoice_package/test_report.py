"""From python/: python3 -EBS -m unittest invoice_package.test_report"""

import csv
import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from first_worker.app_jobs.jobs import Jobs


class ReportTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.database = Path(tmp.name).resolve() / "queue.sqlite"
        self.folder = self.database.parent / "report"
        self.jobs = Jobs(self.database)
        self.jobs.init()

    def invoke(self, command, *, fails=False):
        module = "first_worker.app_jobs" if command == "work" else "invoice_package"
        args = [sys.executable, "-EBS", "-m", module, command, self.database]
        if command == "export":
            args.append(self.folder)
        result = subprocess.run(args, capture_output=True, text=True, check=False)
        self.assertEqual(result.returncode, 1 if fails else 0, result.stderr)
        return result.stderr if fails else result.stdout

    def test_resume_then_move_package(self):
        self.invoke("approve-demo")  # Discard the caller's reply.
        self.invoke("work")
        self.assertEqual(self.invoke("check"), "A succeeded\nB pending\n")
        self.assertIn("still pending", self.invoke("export", fails=True))
        self.assertFalse(self.folder.exists())
        self.invoke("work")
        before = self.database.read_bytes()
        self.invoke("export")
        self.assertIn("matches", self.invoke("export"))
        self.assertEqual(self.database.read_bytes(), before)

        moved = self.folder.rename(self.folder.with_name("monthly close"))
        descriptor = json.loads((moved / "datapackage.json").read_bytes())
        rows = {}
        for resource in descriptor["resources"]:
            path = moved / resource["path"]
            self.assertEqual(path, moved / (resource["name"] + ".csv"))
            data = path.read_bytes()
            self.assertEqual(resource["bytes"], len(data))
            self.assertEqual(resource["hash"], "sha256:" + hashlib.sha256(data).hexdigest())
            rows[resource["name"]] = list(csv.reader(data.decode().splitlines()))[1:]
        self.assertEqual(rows["payments"], [["A", "125", "2"], ["B", "80", ""]])
        self.assertEqual(rows["candidates"][-2:], [["B", "1", "50"], ["B", "2", "50"]])

        self.folder = moved
        altered = moved / "payments.csv"
        altered.write_bytes(b"changed")
        self.assertIn("fresh report folder", self.invoke("export", fails=True))
        self.assertEqual(altered.read_bytes(), b"changed")

    def test_interrupted_approval(self):
        self.jobs.submit(1, "A", {"payment": 125, "invoices": [50, 75, 100]})
        self.jobs.work_one()
        self.assertIn("B: missing", self.invoke("check", fails=True))
        self.assertEqual(self.invoke("approve-demo"), "A succeeded\nB pending\n")
        self.invoke("work")
        self.invoke("export")
        self.assertFalse(self.jobs.work_one())

    def test_unrelated_receipts_cannot_supply_the_report(self):
        self.jobs.submit(2, "A", {"payment": 125, "invoices": [50, 75, 100]})
        self.jobs.work_one()
        self.assertIn("missing", self.invoke("export", fails=True))
        self.jobs.submit(1, "A", {"payment": 125, "invoices": [75, 50, 100]})
        self.jobs.work_one()
        self.assertIn("different", self.invoke("export", fails=True))
        self.assertFalse(self.folder.exists())
