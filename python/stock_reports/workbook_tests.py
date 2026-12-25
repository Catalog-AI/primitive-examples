"""Offline tests for the optional XLSX action. The action is only registered inside each test."""

import csv
from io import BytesIO
from unittest.mock import patch
from zipfile import ZipFile

from django.contrib import admin, messages
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.test import RequestFactory, TestCase
from django.urls import reverse
from openpyxl import load_workbook

from test_forecasts import ANSWER, RUN, Fixture

from .admin import StockReportAdmin
from .csv_response import report_csv
from .models import StockReport
from .workbook import download_workbook


class WorkbookTest(TestCase):
    def setUp(self):
        self.jobs = Fixture()
        self.enterContext(self.settings(INVENTORY_API=self.jobs.api))
        self.enterContext(patch("inventory_api.http.client.HTTPSConnection", self.jobs.connection))
        self.enterContext(patch.object(
            StockReportAdmin, "actions", (*StockReportAdmin.actions, download_workbook),
        ))
        self.user = get_user_model().objects.create_user(username="east-viewer", is_staff=True)
        self.other = get_user_model().objects.create_user(username="west-viewer", is_staff=True)
        self.user.user_permissions.add(Permission.objects.get(
            content_type__app_label="stock_reports", codename="view_stockreport",
        ))
        self.client.force_login(self.user)
        self.url = reverse("admin:stock_reports_stockreport_changelist")
        self.row = self.completed(self.user, 42, 300, ANSWER)

    def completed(self, owner, item, stock, output):
        row = StockReport.capture(owner, item, stock)
        row.state, row.output = "succeeded", output
        row.save()
        return row

    def download(self, *rows, **data):
        """Every download, allowed or refused, must leave the reports and Jobs untouched."""
        before = list(StockReport.objects.order_by("pk").values())
        response = self.client.post(self.url, {
            "action": "download_workbook", "index": "0",
            "_selected_action": [str(r.pk) for r in rows], **data,
        })
        self.assertEqual(list(StockReport.objects.order_by("pk").values()), before)
        self.assertFalse(self.jobs.calls)
        return response

    def records(self, response):
        self.assertEqual(response.status_code, 200)
        book = load_workbook(BytesIO(response.content))
        self.assertEqual(book.sheetnames, ["Stock reports"])
        sheet = book.active
        self.assertEqual(sheet.auto_filter.ref, sheet.dimensions)
        self.assertEqual(sheet.freeze_panes, "A2")
        self.assertGreaterEqual(sheet.column_dimensions["B"].width, 35)
        for row in sheet.iter_rows(min_row=2):
            self.assertEqual([c.data_type for c in row], ["n", "s", "n", "n", "n", "n"])
            self.assertEqual(row[4].number_format, "#,##0")
        return [list(record) for record in sheet.values]

    def test_workbook_matches_the_csv_and_leaks_no_metadata(self):
        self.row.run = RUN
        self.row.save()
        most = {"trials": 100000, "stockouts": 100000, "totalShortfall": 60000000}
        none = {"trials": 100000, "stockouts": 0, "totalShortfall": 0}
        rows = [
            self.row,
            self.completed(self.user, 7, 0, most),
            self.completed(self.user, 9, 10000, none),
        ]
        response = self.download(*reversed(rows))
        records = self.records(response)
        self.assertEqual(
            response["Content-Type"],
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        self.assertEqual(response["Content-Disposition"], 'attachment; filename="stock-reports.xlsx"')
        self.assertEqual(records, [
            ["item", "captured", "stock", "trials", "stockouts", "shortfall"],
            [42, rows[0].captured.isoformat(), 300, 100000, 49415, 1319085],
            [7, rows[1].captured.isoformat(), 0, 100000, 100000, 60000000],
            [9, rows[2].captured.isoformat(), 10000, 100000, 0, 0],
        ])
        for record in records[1:]:
            self.assertEqual([type(value) for value in record], [int, str, int, int, int, int])
        self.assertEqual(
            [[str(value) for value in record] for record in records],
            list(csv.reader(report_csv(rows).content.decode().splitlines())),
        )

        # Cells can't show document properties or other parts, so scan the whole archive.
        with ZipFile(BytesIO(response.content)) as archive:
            parts = b"\n".join(archive.read(name) for name in archive.namelist())
        private = [self.user.username, self.jobs.key, RUN, "succeeded", *self.row.target.values()]
        for row in rows:
            private += [str(row.request_key), row.request_key.hex]
        for value in private:
            self.assertNotIn(value.encode(), parts)

    def test_action_marks_its_own_response_private(self):
        # Admin views add no-store themselves, so the test client can't show a missing header.
        request = RequestFactory().post(self.url, {"_selected_action": [str(self.row.pk)]})
        request.user = self.user
        response = download_workbook(
            admin.site.get_model_admin(StockReport), request, StockReport.objects.all(),
        )
        self.assertCountEqual(response["Cache-Control"].split(", "), ["private", "no-store"])

    def test_another_owner_is_denied_alone_or_in_a_mixed_selection(self):
        other = self.completed(self.other, 77, 300, ANSWER)
        self.assertEqual(self.download(other).status_code, 403)
        self.assertEqual(self.download(self.row, other).status_code, 403)

    def test_one_unavailable_row_refuses_the_whole_selection(self):
        bad = self.completed(self.user, 57, 300, ANSWER)
        for state, output in [
            ("pending", None),
            ("pending", ANSWER),
            ("failed", ANSWER),
            ("succeeded", None),
            ("succeeded", {**ANSWER, "stockouts": -1}),
            ("succeeded", {**ANSWER, "totalShortfall": 49415 * 300 + 1}),
            ("succeeded", {**ANSWER, "extra": "private"}),
        ]:
            with self.subTest(state=state, output=output):
                StockReport.objects.filter(pk=bad.pk).update(state=state, output=output)
                response = self.download(self.row, bad)
                self.assertNotIn("Content-Disposition", response)
                shown = messages.get_messages(response.wsgi_request)
                self.assertEqual([message.level for message in shown], [messages.ERROR])
                self.assertRedirects(response, self.url)  # Also clears the message.

    def test_lost_view_permission_stops_the_next_download(self):
        self.assertEqual(download_workbook.allowed_permissions, ["view"])
        self.assertEqual(self.download(self.row).status_code, 200)
        self.user.user_permissions.clear()
        self.assertEqual(self.download(self.row).status_code, 403)

    def test_120_rows_are_allowed_and_121_are_denied(self):
        rows = [self.row] + [self.completed(self.user, item, 300, ANSWER) for item in range(1, 120)]
        records = self.records(self.download(*rows))
        self.assertEqual([record[0] for record in records[1:]], [42, *range(1, 120)])
        rows.append(self.completed(self.user, 120, 300, ANSWER))
        self.assertEqual(self.download(*rows).status_code, 403)

    def test_empty_selection_returns_no_file(self):
        response = self.download()
        self.assertNotIn("Content-Disposition", response)
        self.assertEqual(response.status_code, 302)

    def test_select_across_is_denied_even_for_one_owned_row(self):
        self.assertEqual(self.download(self.row, select_across="1").status_code, 403)
