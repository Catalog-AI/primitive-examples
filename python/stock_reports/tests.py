import csv
import sqlite3
import tempfile
import uuid
from contextlib import closing
from io import StringIO
from pathlib import Path
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.core.management import call_command, CommandError
from django.db import connection, transaction
from django.test import TransactionTestCase
from django.urls import reverse

from first_worker import local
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

    def test_local_worker_requires_explicit_demo_settings(self):
        folder = self.enterContext(tempfile.TemporaryDirectory())
        api = local.LocalJob(Path(folder) / "jobs.sqlite3")
        for debug, client in [(False, api), (True, self.jobs.api), (True, None)]:
            with self.settings(DEBUG=debug, INVENTORY_API=client):
                with self.assertRaises(CommandError):
                    call_command("local_forecast", "--init")
                with self.assertRaisesRegex(CommandError, "DEBUG"):
                    call_command("local_forecast", "--status", "1")
        self.assertFalse(api.database.exists())
        self.assertFalse(self.jobs.calls)

    def test_local_worker_matches_the_saved_request_not_the_first_job(self):
        folder = self.enterContext(tempfile.TemporaryDirectory())
        api = local.LocalJob(Path(folder) / "jobs.sqlite3", lose_reply=True)
        self.enterContext(self.settings(DEBUG=True, INVENTORY_API=api))
        call_command("local_forecast", "--init", stdout=StringIO())
        first = StockReport.capture(self.user, 11, 100)
        self.action("start", first)  # Saved locally, but the reply was lost.
        api.lose_reply = False
        second = StockReport.capture(self.user, 42, 300)
        self.action("start", second)
        second.refresh_from_db()

        def work(report):
            call_command("local_forecast", "--report", str(report.pk), stdout=StringIO())

        with self.assertRaises(CommandError):
            call_command("local_forecast", "--init")
        with self.assertRaises(CommandError):
            work(first)
        rows = StockReport.objects.filter(pk=second.pk)
        for field, value in [("stock", 301), ("run", RUN), ("request_key", uuid.uuid4())]:
            rows.update(**{field: value})
            with self.assertRaises(CommandError):
                work(second)
            with self.assertRaises(CommandError):
                call_command("local_forecast", "--status", str(second.pk), stdout=StringIO())
            rows.update(**{field: getattr(second, field)})
        work(second)
        with self.assertRaises(CommandError):
            work(second)
        self.action("refresh", second)
        second.refresh_from_db()
        self.assertEqual(second.output, ANSWER)
        self.action("start", first)  # Recover the original receipt, still waiting.
        first.refresh_from_db()
        self.assertEqual(api.read(first.run), {"status": "queued"})

    def pending_local_report(self):
        folder = self.enterContext(tempfile.TemporaryDirectory())
        api = local.LocalJob(Path(folder) / "jobs #1.sqlite3")
        self.enterContext(self.settings(DEBUG=True, INVENTORY_API=api))
        local.init(api.database)
        row = StockReport.capture(self.user, 42, 300)
        self.action("start", row)
        return row, api.database

    def test_local_status_after_losing_the_worker_reply(self):
        row, _ = self.pending_local_report()

        def command(option="--status"):
            return call_command("local_forecast", option, str(row.pk), stdout=StringIO())

        with patch.object(local, "calculate") as calculate:
            self.assertIn("No result saved", command())
            with patch.object(local, "_source_digest", return_value=b"changed"):
                for option in ("--status", "--report"):
                    with self.assertRaisesRegex(CommandError, "Calculation changed"):
                        command(option)
            calculate.assert_not_called()

        command("--report")  # Lose the final reply.
        with patch.object(local, "_source_digest", return_value=b"changed"):
            self.assertEqual(
                command(), "Result saved. Choose 'Check one forecast without submitting' in admin."
            )
        row.refresh_from_db()
        self.assertEqual(row.state, "pending")
        self.assertIsNone(row.output)
        self.action("refresh", row)
        row.refresh_from_db()
        self.assertEqual(row.output, ANSWER)
        with self.assertRaises(CommandError):
            command()

    def test_local_status_rejects_an_invalid_saved_result(self):
        row, database = self.pending_local_report()
        with closing(sqlite3.connect(database, isolation_level=None)) as db:
            db.execute("UPDATE demo SET answer='{}'")
        with self.assertRaisesRegex(CommandError, "Invalid saved forecast"):
            call_command("local_forecast", "--status", str(row.pk))
