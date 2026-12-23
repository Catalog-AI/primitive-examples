import csv
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.db import connection, transaction
from django.test import TransactionTestCase
from django.urls import reverse

from test_forecasts import ANSWER, RUN, Fixture

from .models import StockReport


class StockReportTest(TransactionTestCase):
    def setUp(self):
        self.jobs = Fixture()
        self.enterContext(self.settings(INVENTORY_API=self.jobs.api))
        self.enterContext(patch("inventory_api.http.client.HTTPSConnection", self.jobs.connection))
        self.user = get_user_model().objects.create_user(username="east", is_staff=True)
        self.other = get_user_model().objects.create_user(username="west", is_staff=True)
        self.user.user_permissions.add(*Permission.objects.filter(
            content_type__app_label="stock_reports",
            codename__in=["view_stockreport", "change_stockreport"],
        ))
        self.client.force_login(self.user)
        self.url = reverse("admin:stock_reports_stockreport_changelist")
        self.row = StockReport.capture(self.user, 42, 300)

    def action(self, name, *rows):
        return self.client.post(self.url, {
            "action": name, "index": "0", "_selected_action": [str(r.pk) for r in rows],
        })

    def test_lost_reply_then_read_and_export(self):
        self.jobs.drop = True

        def check_commit(path):
            self.assertFalse(connection.in_atomic_block)
            if path == "/v1/jobs/inventory/runs":
                self.row.refresh_from_db()
                self.assertEqual(self.row.state, "unconfirmed")
                self.assertIsNotNone(self.row.sent)

        self.jobs.on_call = check_commit
        self.assertEqual(self.action("start", self.row).status_code, 302)
        self.action("refresh", self.row)
        self.assertEqual(len(self.jobs.requests), 1)
        self.assertEqual(self.action("download", self.row).status_code, 302)
        self.action("start", self.row)
        self.action("start", self.row)
        self.assertEqual(len(self.jobs.requests), 2)
        self.assertEqual(self.jobs.requests[0], self.jobs.requests[1])
        self.assertEqual(len(self.jobs.accepted), 1)
        self.action("refresh", self.row)
        self.row.refresh_from_db()
        self.assertEqual(self.row.run, RUN)
        self.assertEqual(self.row.output, ANSWER)
        response = self.action("download", self.row)
        self.assertIn("no-store", response["Cache-Control"])
        header, record = csv.reader(response.content.decode().splitlines())
        self.assertEqual(header, ["item", "captured", "stock", "trials", "stockouts", "shortfall"])
        self.assertEqual(record, ["42", self.row.captured.isoformat(), "300", "100000", "49415", "1319085"])

    def test_outer_rollback_never_submits(self):
        with transaction.atomic():
            self.assertEqual(self.action("start", self.row).status_code, 302)
            self.assertFalse(self.jobs.calls)
            transaction.set_rollback(True)
        self.assertFalse(self.jobs.calls)
        self.row.refresh_from_db()
        self.assertEqual(self.row.state, "ready")

    def test_change_permission_revoked_before_commit(self):
        with transaction.atomic():
            self.action("start", self.row)
            self.user.user_permissions.clear()
        self.assertFalse(self.jobs.calls)

    def test_other_account_cannot_start_or_export_even_in_a_mixed_selection(self):
        other = StockReport.capture(self.other, 77, 300)
        self.assertEqual(self.action("start", other).status_code, 403)
        self.assertFalse(self.jobs.calls)
        StockReport.objects.update(output=ANSWER, state="succeeded")
        self.assertEqual(self.action("download", self.row, other).status_code, 403)
        self.assertEqual(self.action("download", other).status_code, 403)
        self.assertNotContains(self.client.get(self.url), ">77<")

    def test_changed_stock_does_not_reuse_the_approval(self):
        with transaction.atomic():
            self.action("start", self.row)
            StockReport.objects.filter(pk=self.row.pk).update(stock=301)
        self.assertFalse(self.jobs.calls)

    def test_viewer_can_export_completed_rows_but_cannot_launch(self):
        self.user.user_permissions.remove(Permission.objects.get(codename="change_stockreport"))
        self.action("start", self.row)
        self.assertFalse(self.jobs.calls)
        second = StockReport.capture(self.user, 57, 300)
        StockReport.objects.update(output=ANSWER, state="succeeded")
        response = self.action("download", self.row, second)
        self.assertEqual(response.status_code, 200)
        self.assertEqual([row[0] for row in list(csv.reader(response.content.decode().splitlines()))[1:]], ["42", "57"])

    def test_an_invalid_result_stays_out_of_the_csv(self):
        self.action("start", self.row)
        self.jobs.detail["output"] = {**ANSWER, "stockouts": -1}
        self.action("refresh", self.row)
        self.row.refresh_from_db()
        self.assertEqual(self.row.state, "pending")
        self.assertEqual(self.action("download", self.row).status_code, 302)
