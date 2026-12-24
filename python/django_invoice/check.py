"""Exercise the named backend in a disposable Django process."""

import json
import subprocess
import sys
import unittest
from functools import partial
from pathlib import Path
from tempfile import TemporaryDirectory

import django
from django.db import connection, transaction
from django.tasks import TaskResultStatus, task
from django.tasks.exceptions import InvalidTask, TaskResultDoesNotExist

from first_worker.app_jobs.jobs import Jobs

from .backend import BATCH, KEY


def unrelated():
    raise AssertionError("Unexpected task execution")


class InvoiceTest(unittest.TestCase):
    def test_handoff(self):
        from django.conf import settings

        with TemporaryDirectory() as directory:
            queue = Path(directory) / "reports.sqlite"
            Jobs(queue).init()
            settings.configure(
                DATABASES={"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}},
                TASKS={"invoices": {
                    "BACKEND": "django_invoice.backend.InvoiceBackend",
                    "OPTIONS": {"DATABASE": queue, "APPROVE_DEMO": True},
                }},
            )
            django.setup()
            self.addCleanup(connection.close)
            from .tasks import match

            with self.assertRaises(InvalidTask):
                task(unrelated, backend="invoices")
            with self.assertRaises(InvalidTask):
                match.enqueue({"invoices": [50, 75], "payment": 125.0})
            submit = partial(match.enqueue, json.loads(BATCH))
            with transaction.atomic():
                with self.assertRaises(InvalidTask):
                    submit()
                transaction.on_commit(submit)
                transaction.set_rollback(True)
            with self.assertRaises(TaskResultDoesNotExist):
                match.get_result(KEY)

            with transaction.atomic():
                transaction.on_commit(submit)  # Discard the reply.
            result = match.get_result(KEY)
            self.assertEqual(result.status, TaskResultStatus.READY)
            with self.assertRaises(ValueError):
                _ = result.return_value
            subprocess.run(
                [sys.executable, "-EBS", "-m", "first_worker.app_jobs", "work", str(queue)],
                check=True,
            )
            result.refresh()
            self.assertEqual(result.status, TaskResultStatus.SUCCESSFUL)
            self.assertEqual(result.return_value, {"minimumInvoices": 2})
            self.assertEqual(submit().id, KEY)
            self.assertFalse(Jobs(queue).work_one())


if __name__ == "__main__":
    unittest.main()
