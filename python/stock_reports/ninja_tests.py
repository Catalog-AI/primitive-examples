"""Optional API tests. The admin example still runs without django-ninja."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.test import TransactionTestCase, override_settings
from django.urls import path, reverse
from ninja import NinjaAPI

from test_forecasts import ANSWER, RUN, Fixture

from .models import StockReport
from .ninja_api import router
from .test_urls import urlpatterns as admin_urls

api = NinjaAPI(urls_namespace="reports")
api.add_router("/reports", router)
urlpatterns = [*admin_urls, path("api/", api.urls)]


@override_settings(ROOT_URLCONF=__name__)
class ReportDownloadTest(TransactionTestCase):
    def setUp(self):
        self.jobs = Fixture()
        self.enterContext(self.settings(INVENTORY_API=self.jobs.api))
        self.enterContext(patch("inventory_api.http.client.HTTPSConnection", self.jobs.connection))
        self.owner = get_user_model().objects.create_user(username="east", is_staff=True)
        self.other = get_user_model().objects.create_user(username="west", is_staff=True)
        self.permissions = Permission.objects.filter(content_type__app_label="stock_reports")
        self.owner.user_permissions.add(self.permissions.get(codename="change_stockreport"))
        self.other.user_permissions.add(self.permissions.get(codename="view_stockreport"))
        self.client.force_login(self.owner)
        self.report = StockReport.capture(self.owner, 42, 300)
        self.url = f"/api/reports/{self.report.pk}/download"

    def action(self, name):
        return self.client.post(reverse("admin:stock_reports_stockreport_changelist"), {
            "action": name, "index": "0", "_selected_action": str(self.report.pk),
        })

    def read(self, code, state=None):
        calls = list(self.jobs.calls)
        response = self.client.get(self.url)
        self.assertEqual(self.jobs.calls, calls)
        self.assertEqual(response.status_code, code)
        if state:
            self.assertEqual(response.json(), {"state": state})
            self.assertIn("no-store", response["Cache-Control"])
        return response

    def test_lost_reply_then_same_report_after_admin_retry(self):
        self.read(409, "ready")
        self.jobs.drop = True
        self.assertEqual(self.action("start").status_code, 302)
        self.read(409, "unconfirmed")
        self.assertEqual(self.action("start").status_code, 302)
        self.assertEqual(len(self.jobs.requests), 2)
        self.assertEqual(self.jobs.requests[0], self.jobs.requests[1])
        self.assertEqual(len(self.jobs.accepted), 1)
        self.read(202, "pending")
        self.assertEqual(self.action("refresh").status_code, 302)
        self.report.refresh_from_db()
        self.assertEqual(self.report.run, RUN)
        self.assertEqual(self.report.output, ANSWER)
        file = self.read(200)
        self.assertEqual(file.content, self.action("download").content)
        self.assertEqual(file["Content-Type"], "text/csv")
        self.assertIn("attachment", file["Content-Disposition"])
        self.assertEqual(file["Cache-Control"], "private, no-store")
        self.assertIn(b",300,100000,49415,1319085", file.content)
        self.assertEqual(self.read(200).content, file.content)

    def test_session_owner_and_current_permissions(self):
        StockReport.objects.update(state="succeeded", output=ANSWER)
        self.client.logout()
        self.read(401)
        self.client.force_login(self.other)
        self.read(404)
        self.client.force_login(self.owner)
        self.owner.user_permissions.clear()
        self.read(404)
        self.owner.user_permissions.add(self.permissions.get(codename="view_stockreport"))
        self.read(200)
        self.owner.is_staff = False
        self.owner.save()
        self.read(404)
        self.assertEqual(self.client.post(self.url).status_code, 405)
        self.assertFalse(self.jobs.calls)

    def test_failed_or_invalid_output_never_downloads(self):
        for state in ("failed", "timed_out", "cancelled"):
            StockReport.objects.update(state=state)
            self.read(409, state)
        StockReport.objects.update(state="pending", run=None)
        self.read(409, "invalid")
        StockReport.objects.update(state="succeeded", output={**ANSWER, "stockouts": True})
        self.read(409, "invalid")
        self.assertEqual(self.action("download").status_code, 302)

    def test_schema_separates_the_download_from_status_json(self):
        paths = api.get_openapi_schema()["paths"]
        responses = paths["/api/reports/{report_id}/download"]["get"]["responses"]
        self.assertEqual(responses[200]["content"], {
            "text/csv": {"schema": {"type": "string", "format": "binary"}},
        })
        for status in (202, 409):
            self.assertEqual(set(responses[status]["content"]), {"application/json"})
