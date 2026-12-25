import json
import sqlite3
import subprocess
import sys
import unittest
from contextlib import closing
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

SCRIPT = Path(__file__).resolve().with_name("compare.py")
SOURCES = SCRIPT.parents[1] / "django-match/jobs"


def run(*args):
    return subprocess.run([sys.executable, "-ISB", SCRIPT, *args],
                          capture_output=True, text=True, timeout=30)


class CompareTest(unittest.TestCase):
    def setUp(self):
        scratch = TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.parent = Path(scratch.name)

    def save(self, parent):
        saved = run("save", parent)
        self.assertEqual(saved.returncode, 0, saved.stderr)
        self.assertEqual(json.loads(saved.stdout)["state"], "pending")
        return parent / "fastapi-match/jobs.sqlite3"

    def test_work_and_retry_after_lost_reply(self):
        queue = self.save(self.parent)
        first = run("work", self.parent, self.parent / "stage")
        self.assertEqual(first.returncode, 0, first.stderr)
        self.assertEqual(json.loads(first.stdout)["result"], {"minimumInvoices": 2})
        finished = queue.read_bytes()

        retry = run("work", self.parent, self.parent / "retry")
        self.assertEqual((retry.returncode, retry.stdout), (0, first.stdout), retry.stderr)
        self.assertNotEqual(run("save", self.parent).returncode, 0)
        self.assertNotEqual(run("work", self.parent, self.parent / "stage").returncode, 0)
        self.assertEqual(queue.read_bytes(), finished)

        for stage in (self.parent / "stage", self.parent / "retry"):
            self.assertEqual((stage / "input.json").read_bytes(),
                             b'{"invoices":[6000,2500,9000,6000,3500],"payment":12000}')
            self.assertEqual((stage / "result.json").read_bytes(), b'{"minimumInvoices":2}')
            proof = json.loads((stage / "comparison.json").read_bytes())
            self.assertEqual(proof.pop("name"), "payment-match")
            for field, name in {
                "inputSha256": "input.json", "resultSha256": "result.json",
                "sourceSha256": "jobs/calculation.ts",
                "entrySha256": "jobs/payment-match.ts",
                "manifestSha256": "jobs/payment-match.json",
            }.items():
                data = (stage / name).read_bytes()
                self.assertEqual(proof.pop(field), sha256(data).hexdigest())
                if name.startswith("jobs/"):
                    self.assertEqual(data, (SOURCES / Path(name).name).read_bytes())
            self.assertEqual(proof, {})

    def test_unexpected_records_stop_before_work(self):
        for number, change in enumerate([
            "UPDATE app_jobs SET revision='stale'",
            "UPDATE app_jobs SET owner='int:8'",
            "UPDATE app_jobs SET payload='{}'",
            "UPDATE app_jobs SET result='{\"minimumInvoices\":3}'",
            "INSERT INTO app_jobs SELECT owner, 'other', revision, payload, NULL FROM app_jobs",
        ]):
            with self.subTest(change):
                parent = self.parent / str(number)
                parent.mkdir(mode=0o700)
                queue = self.save(parent)
                with closing(sqlite3.connect(queue)) as db, db:
                    db.execute(change)
                before = queue.read_bytes()
                stopped = run("work", parent, parent / "stage")
                self.assertNotEqual(stopped.returncode, 0)
                self.assertIn("Unexpected or stale", stopped.stderr)
                self.assertEqual(queue.read_bytes(), before)
                self.assertFalse((parent / "stage").exists())

    def test_shared_parent_stops_before_creating_a_queue(self):
        self.parent.chmod(0o755)
        self.assertNotEqual(run("save", self.parent).returncode, 0)
        self.assertEqual(list(self.parent.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
