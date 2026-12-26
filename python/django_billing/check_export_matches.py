"""Copy to billing/test_export_matches.py. Use the development model in README.md."""

import csv
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from django.contrib import admin
from django.contrib.auth.models import Permission, User
from django.contrib.contenttypes.models import ContentType
from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.test import RequestFactory, TransactionTestCase

from first_worker.app_jobs.jobs import Jobs

from .export_matches import export_matches, finish
from .match_csv import MatchCsv
from .match_rows import Denied
from .matches import queue_approved
from .models import InvoiceReview


class Reviews(admin.ModelAdmin):
    def has_export_permission(self, request):
        return request.user.is_staff

    def get_export_queryset(self, request):
        return self.get_queryset(request).filter(approved_by=request.user)


class ReviewSample:
    """Shared setup for the disposable demo and the development checks."""

    def prepare(self, path):
        self.queue = Jobs(path)
        self.queue.init()
        self.staff = User.objects.create_user(username="reviewer", is_staff=True)
        self.staff.user_permissions.add(*Permission.objects.filter(
            content_type__app_label="billing",
            codename__in=["view_invoicereview", "change_invoicereview", "export_matchcsv"],
        ))
        self.admin = Reviews(InvoiceReview, admin.AdminSite(name="billing"))

        def approve(owner, reference, amounts):
            row = InvoiceReview.objects.create(
                owner=owner, approved_by=self.staff, reference=reference,
                batch={"invoices": amounts, "payment": 120},
            )
            queue_approved(row.pk, self.staff)
            return row

        self.other = approve(User.objects.create_user(username="west"), "dec", [120])
        self.owner = User.objects.create_user(username="east")
        self.first = approve(self.owner, "dec", [50, 70])
        self.second = approve(self.owner, "jan", [80, 10])
        self.ids = [self.first.pk, self.second.pk]

    def action(self, ids, *, visible=None, across="0"):
        request = RequestFactory().post("/", {"_selected_action": ids, "select_across": across})
        request.user = self.staff
        queryset = InvoiceReview.objects.filter(pk__in=ids if visible is None else visible)
        return export_matches(self.admin, request, queryset)


class ExportTest(ReviewSample, TransactionTestCase):
    def setUp(self):
        path = Path(self.enterContext(TemporaryDirectory())) / "matches.sqlite"
        self.enterContext(self.settings(INVOICE_MATCH_DATABASE=path))
        self.prepare(path)

    def test_pending_reopen_and_current_permissions(self):
        with transaction.atomic():
            self.assertEqual(self.action(self.ids).status_code, 202)
            transaction.set_rollback(True)
        self.assertFalse(MatchCsv.objects.exists())

        response = self.action(self.ids)
        key = json.loads(response.content)["key"]
        self.assertEqual(json.loads(self.action(self.ids[::-1]).content)["key"], key)
        self.assertEqual(MatchCsv.objects.count(), 1)

        permission = Permission.objects.get(
            content_type__app_label="billing", codename="export_matchcsv",
        )
        self.staff.user_permissions.remove(permission)
        with self.assertRaises(Denied):
            finish(key)
        self.assertEqual(self.queue.read(self.owner.pk, "dec")["state"], "pending")
        self.staff.user_permissions.add(permission)

        self.assertEqual(finish(key), "Saved")
        self.assertEqual(finish(key), "Already saved")
        self.assertEqual(self.queue.read(self.other.owner_id, "dec")["state"], "pending")
        response = self.action(self.ids[::-1])
        self.assertEqual(response.status_code, 200)
        self.assertIn("no-store", response["Cache-Control"])
        self.assertEqual(list(csv.reader(io.StringIO(response.content.decode()))), [
            ["review_id", "minimum_invoices"], [str(self.first.pk), "2"], [str(self.second.pk), ""],
        ])

        self.staff.user_permissions.remove(permission)
        with self.assertRaises(PermissionDenied):
            self.action(self.ids)

    def test_worker_honors_the_sites_additional_export_permission(self):
        permission = Permission.objects.create(
            content_type=ContentType.objects.get_for_model(InvoiceReview),
            codename="report_invoicereview", name="Can run reports",
        )
        with self.settings(IMPORT_EXPORT_EXPORT_PERMISSION_CODE="report"):
            self.staff.user_permissions.add(permission)
            key = json.loads(self.action(self.ids).content)["key"]
            self.staff.user_permissions.remove(permission)
            with self.assertRaises(Denied):
                finish(key)
            self.assertEqual(self.queue.read(self.owner.pk, "dec")["state"], "pending")
            with self.assertRaises(PermissionDenied):
                self.action(self.ids)

    def test_ready_match_stays_inline(self):
        self.queue.work_request(self.owner.pk, self.first.reference)
        self.assertEqual(self.action([self.first.pk]).status_code, 200)
        self.assertFalse(MatchCsv.objects.exists())

    def test_selection_cannot_widen(self):
        with self.assertRaises(PermissionDenied):
            self.action(self.ids, visible=self.ids[:1])
        with self.assertRaises(PermissionDenied):
            self.action(self.ids, across="1")
        with self.assertRaises(PermissionDenied):
            self.action([self.other.pk, self.second.pk])
        self.assertFalse(MatchCsv.objects.exists())
