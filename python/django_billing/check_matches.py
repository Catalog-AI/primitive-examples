"""Copy into billing/test_matches.py in the development project."""

import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from django.contrib.auth.models import Permission, User
from django.db import transaction
from django.http import Http404
from django.test import TransactionTestCase

import first_worker
from first_worker.app_jobs.jobs import Jobs

from .matches import queue_approved, saved_match
from .models import InvoiceReview


class MatchTest(TransactionTestCase):
    def test_same_reference_for_two_customers(self):
        staff = User.objects.create_user(username="reviewer", is_staff=True)
        staff.user_permissions.add(Permission.objects.get(
            content_type__app_label="billing", codename="change_invoicereview",
        ))

        def review(username, amounts):
            return InvoiceReview.objects.create(
                owner=User.objects.create_user(username=username),
                reference="december", approved_by=staff,
                batch={"invoices": amounts, "payment": 120},
            )

        a = review("alice", [120, 30])
        b = review("bob", [50, 70])
        directory = Path(self.enterContext(TemporaryDirectory()))
        queue = directory / "matches.sqlite"
        Jobs(queue).init()
        with self.settings(INVOICE_MATCH_DATABASE=queue):
            with transaction.atomic():
                queue_approved(a.pk, staff)
                transaction.set_rollback(True)
            self.assertIsNone(saved_match(a.pk, a.owner))
            for row in (a, b, a):
                queue_approved(row.pk, staff)
                self.assertEqual(saved_match(row.pk, row.owner)["state"], "pending")

            for _ in range(2):
                subprocess.run(
                    [sys.executable, "-EBS", "-m", "first_worker.app_jobs", "work", str(queue)],
                    cwd=Path(first_worker.__file__).resolve().parents[1], check=True, timeout=30,
                )
            self.assertEqual(saved_match(a.pk, a.owner)["result"], {"minimumInvoices": 1})
            self.assertEqual(saved_match(b.pk, b.owner)["result"], {"minimumInvoices": 2})
            with self.assertRaises(Http404):
                saved_match(a.pk, b.owner)
            self.assertFalse(Jobs(queue).work_one())
