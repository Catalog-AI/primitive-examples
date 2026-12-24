"""Show where a task runs relative to a Django POST, by event order alone."""

import json
import subprocess
import sys
import unittest
from functools import partial
from pathlib import Path
from tempfile import TemporaryDirectory

import django
from django.db import connection, transaction
from django.http import HttpResponse
from django.tasks import task
from django.tasks.exceptions import TaskResultDoesNotExist
from django.urls import path
from django.views.decorators.http import require_POST

from first_worker.app_jobs.jobs import Jobs

from .backend import BATCH, KEY

events = []


def sql(statement):
    with connection.cursor() as cursor:
        cursor.execute(statement)
        return cursor.fetchone()


def record_task():
    state = "transaction open" if connection.in_atomic_block else "committed"
    events.append(f"task ({state})")


@require_POST
def direct(request):
    with transaction.atomic():
        sql("INSERT INTO approval DEFAULT VALUES")
        task(record_task).enqueue()
        events.append("block done")
    events.append("block exited")
    return HttpResponse(status=204)


@require_POST
def after_commit(request):
    with transaction.atomic():
        sql("INSERT INTO approval DEFAULT VALUES")
        transaction.on_commit(task(record_task).enqueue)
        events.append("block done")
    events.append("block exited")
    return HttpResponse(status=204)


@require_POST
def queued(request, rollback=False):
    from .tasks import match

    with transaction.atomic():
        sql("INSERT INTO approval DEFAULT VALUES")
        transaction.on_commit(partial(match.enqueue, json.loads(BATCH)))
        transaction.set_rollback(rollback)
        events.append("block done")
    events.append("block exited")
    return HttpResponse(status=409 if rollback else 202)


urlpatterns = [
    path("direct/", direct),
    path("after-commit/", after_commit),
    path("queued/", queued),
    path("rollback/", queued, {"rollback": True}),
]


def run(*args):
    return subprocess.run(
        [sys.executable, *args], cwd=Path(__file__).resolve().parents[1],
        check=True, stdout=subprocess.PIPE, text=True, timeout=30,
    ).stdout


def run_invoice(queue):
    # Run the management command in a fresh process with no enqueue grant.
    return run("-B", "-c", """
import sys
import django
from django.conf import settings
from django.core.management import call_command

settings.configure(TASKS={
    "invoices": {
        "BACKEND": "django_invoice.backend.InvoiceBackend",
        "OPTIONS": {"DATABASE": sys.argv[1]},
    },
})
django.setup()
from django_invoice.work_invoice import Command

call_command(Command())
""", str(queue))


class RequestTest(unittest.TestCase):
    def post(self, url, expected=204):
        events.clear()
        self.assertEqual(self.client.post(url).status_code, expected)
        events.append("response")
        print(url, " -> ".join(events))

    def test_request_order(self):
        from django.conf import settings

        self.assertEqual(django.VERSION[:3], (6, 1, 4))
        directory = Path(self.enterContext(TemporaryDirectory()))
        queue = directory / "jobs.sqlite"
        Jobs(queue).init()
        settings.configure(
            ALLOWED_HOSTS=["testserver"], ROOT_URLCONF=__name__,
            DATABASES={"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": directory / "web.sqlite"}},
            TASKS={
                "default": {"BACKEND": "django.tasks.backends.immediate.ImmediateBackend"},
                "invoices": {
                    "BACKEND": "django_invoice.backend.InvoiceBackend",
                    "OPTIONS": {"DATABASE": queue, "APPROVE_DEMO": True},
                },
            },
        )
        django.setup()
        self.addCleanup(connection.close)
        from django.test import Client
        from .tasks import match

        self.client = Client()
        sql("CREATE TABLE approval (id INTEGER PRIMARY KEY)")
        self.post("/direct/")
        self.assertEqual(events, ["task (transaction open)", "block done", "block exited", "response"])
        self.post("/after-commit/")
        self.assertEqual(events, ["block done", "task (committed)", "block exited", "response"])
        self.post("/rollback/", expected=409)
        self.assertEqual(sql("SELECT COUNT(*) FROM approval"), (2,))
        with self.assertRaises(TaskResultDoesNotExist):
            match.get_result(KEY)
        # Neither an earlier request nor another owner's copy is ours to finish.
        jobs = Jobs(queue)
        other = jobs.submit(2, KEY, json.loads(BATCH))
        april = jobs.submit(1, "april-close", json.loads(BATCH))
        self.assertEqual(run_invoice(queue), "Idle. No saved march-close request.\n")
        # Discard the reply. Check the saved receipt in a fresh process without approval.
        events.clear()
        self.client.post("/queued/")
        self.assertEqual(sql("SELECT COUNT(*) FROM approval"), (3,))
        read = ("-B", "-m", "django_invoice", str(queue))
        before = run(*read)
        self.assertEqual(before, "march-close READY\n")
        self.assertEqual(run_invoice(queue), "march-close SUCCESSFUL\n")
        self.assertEqual(run_invoice(queue), "Idle. march-close already succeeded.\n")
        self.assertEqual(jobs.read(2, KEY), other)
        self.assertEqual(jobs.read(1, "april-close"), april)
        after = run(*read)
        self.assertEqual(after, 'march-close SUCCESSFUL\n{"minimumInvoices": 2}\n')
        self.assertEqual(match.get_result(KEY).return_value, {"minimumInvoices": 2})
        print("/queued/ response discarded ->", before.strip(), "-> worker ->", after.strip())


if __name__ == "__main__":
    unittest.main()
