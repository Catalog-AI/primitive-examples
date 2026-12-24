"""Copy to billing/management/commands/record_match.py in a development app."""

import sqlite3

from django.core.exceptions import PermissionDenied
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.tasks import TaskResultStatus
from django.tasks.exceptions import TaskException, TaskResultDoesNotExist

from billing.models import InvoiceMatch, InvoiceReview
from django_invoice.admin_report import reviewed
from django_invoice.backend import KEY
from django_invoice.tasks import match


class Command(BaseCommand):
    help = "Record the completed march-close match without submitting or running a task."

    @transaction.atomic
    def handle(self, *args, **options):
        try:
            review = InvoiceReview.objects.select_related("owner").get(reference=KEY)
            reviewed(review, review.owner)
            if not review.owner.has_perms(("billing.view_invoicereview", "billing.add_invoicematch")):
                raise PermissionDenied
        except (InvoiceReview.DoesNotExist, PermissionDenied):
            raise CommandError("Check the approval, reviewer and permissions.") from None

        try:
            result = match.get_result(KEY)
        except TaskResultDoesNotExist:
            raise CommandError("No saved request. Check the original queue.") from None
        except (TaskException, sqlite3.Error, ValueError):
            raise CommandError("Cannot verify the saved match.") from None
        if result.status != TaskResultStatus.SUCCESSFUL:
            raise CommandError(f"{KEY} {result.status}. No result recorded.")

        data = result.return_value
        count = data.get("minimumInvoices") if isinstance(data, dict) else None
        if type(count) is not int or not 1 <= count <= len(review.batch["invoices"]):
            raise CommandError("Unexpected invoice count.")
        record, created = InvoiceMatch.objects.get_or_create(
            review=review, defaults={"minimum_invoices": count},
        )
        if record.minimum_invoices != count:
            raise CommandError("A different match is already recorded.")
        action = "recorded" if created else "already recorded"
        return f"{KEY} {action} ({count} invoices)"
