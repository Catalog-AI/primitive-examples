"""Copy into an installed development app's management/commands/ directory.

After the request commits, run python manage.py work_invoice once.
Use one operator and keep the queue on a private local disk. Pickup selects
the saved owner and request, but concurrent workers or a restart can repeat
the calculation before the result is saved.
"""

import sqlite3

from django.core.management.base import BaseCommand, CommandError
from django.tasks import TaskResultStatus, task_backends
from django.tasks.exceptions import InvalidTaskBackend, TaskException, TaskResultDoesNotExist

from django_invoice.backend import KEY, OWNER, InvoiceBackend
from first_worker.app_jobs.jobs import Jobs


class Command(BaseCommand):
    help = "Finish one saved march-close request on the configured invoices backend."

    def handle(self, *args, **options):
        try:
            backend = task_backends["invoices"]
            if type(backend) is not InvoiceBackend:
                raise CommandError("Expected django_invoice.backend.InvoiceBackend on invoices.")
            if not hasattr(Jobs, "work_request"):
                raise CommandError("Update first_worker and django_invoice from the same checkout before pickup.")
            queue = Jobs(backend.options["DATABASE"])
            try:
                result = backend.get_result(KEY)
            except TaskResultDoesNotExist:
                return f"Idle. No saved {KEY} request."
            if result.status == TaskResultStatus.SUCCESSFUL:
                return f"Idle. {KEY} already succeeded."

            if result.status != TaskResultStatus.READY or not queue.work_request(OWNER, KEY):
                raise CommandError("Queue changed. Check the saved receipt.")
            result.refresh()
            if result.status != TaskResultStatus.SUCCESSFUL:
                raise CommandError("Could not confirm the saved result.")
            return f"{KEY} {result.status}"
        except (InvalidTaskBackend, KeyError, TypeError, ValueError) as exc:
            raise CommandError("Check the invoices backend and its absolute DATABASE path.") from exc
        except (TaskException, sqlite3.Error, OSError, RuntimeError) as exc:
            raise CommandError("Check the invoice queue, receipt and reviewed calculation.") from exc
