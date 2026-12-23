import csv
import json
from dataclasses import asdict
from datetime import timedelta

from django.conf import settings
from django.contrib import admin, messages
from django.contrib.auth import get_user_model
from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.http import HttpResponse
from django.utils import timezone

from forecasts import _validated_output
from inventory_api import Stopped, require

from .models import StockReport


def process(selected, *, submit):
    # Don't reuse a request's cached permissions after the outer transaction commits.
    user = get_user_model().objects.get(pk=selected.owner_id)
    if not user.is_active or not user.is_staff or not user.has_perm("stock_reports.change_stockreport"):
        raise PermissionDenied
    api = settings.INVENTORY_API
    rows = StockReport.objects.filter(
        pk=selected.pk, owner=user, item=selected.item, stock=selected.stock,
        target=selected.target, request_key=selected.request_key,
    )
    row = rows.get()
    require(row.target == asdict(api.target), "Project or version changed")

    if submit and not row.run:
        quote = api.estimate()
        now = timezone.now()
        if row.sent is None:
            require(quote["available"], "Insufficient budget")
            require(rows.filter(sent=None, run=None).update(sent=now, state="unconfirmed") == 1)
        else:
            require(timedelta() <= now - row.sent < timedelta(hours=1), "Check Runs first")
        # The key, stock and unconfirmed state have committed before this POST.
        run = api._submit_prechecked(row.stock, row.request_key.hex)
        updated = rows.filter(run=None).update(run=run, state="pending")
        require(updated or rows.filter(run=run).exists(), "Conflicting receipt")
    elif not submit and row.run and row.state == "pending":
        detail = api.read(row.run)
        state = detail.get("status")
        if state in ("succeeded", "failed", "cancelled", "timed_out"):
            output = None
            if state == "succeeded":
                output = json.loads(_validated_output(detail.get("output"), row.stock))
            rows.filter(run=row.run, state="pending").update(state=state, output=output)


@admin.register(StockReport)
class StockReportAdmin(admin.ModelAdmin):
    list_display = ("item", "stock", "captured", "state")
    list_display_links = None
    actions = ("start", "refresh", "download")

    def get_queryset(self, request):
        return super().get_queryset(request).filter(owner=request.user)

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def has_change_permission(self, request, obj=None):
        # Only the actions can update the receipt. Never expose an editable snapshot.
        return obj is None and super().has_change_permission(request)

    def has_view_permission(self, request, obj=None):
        return obj is None and super().has_view_permission(request)

    def selected(self, request, queryset):
        ids = set(request.POST.getlist("_selected_action"))
        if request.POST.get("select_across") == "1" or not 1 <= len(ids) <= 120:
            raise PermissionDenied
        rows = list(queryset.filter(owner=request.user).order_by("id")[:121])
        if {str(row.pk) for row in rows} != ids:
            raise PermissionDenied
        return rows

    def schedule(self, request, queryset, *, submit):
        rows = self.selected(request, queryset)
        if len(rows) != 1:
            self.message_user(request, "Select one report.", messages.ERROR)
            return

        def after_commit():
            try:
                process(rows[0], submit=submit)
            except (Stopped, PermissionDenied, StockReport.DoesNotExist, get_user_model().DoesNotExist):
                self.message_user(request, "Report not confirmed. Check access and Runs.", messages.ERROR)

        transaction.on_commit(after_commit)

    @admin.action(permissions=["change"], description="Start or retry one forecast (may use credit)")
    def start(self, request, queryset):
        self.schedule(request, queryset, submit=True)

    @admin.action(permissions=["change"], description="Check one forecast without submitting")
    def refresh(self, request, queryset):
        self.schedule(request, queryset, submit=False)

    @admin.action(permissions=["view"], description="Download completed forecasts as CSV")
    def download(self, request, queryset):
        rows = self.selected(request, queryset)
        if any(row.state != "succeeded" for row in rows):
            self.message_user(request, "Select completed reports only.", messages.ERROR)
            return
        response = HttpResponse(content_type="text/csv", headers={
            "Content-Disposition": 'attachment; filename="stock-reports.csv"',
            "Cache-Control": "private, no-store",
        })
        writer = csv.writer(response)
        writer.writerow(["item", "captured", "stock", "trials", "stockouts", "shortfall"])
        for row in rows:
            data = row.output
            writer.writerow([row.item, row.captured.isoformat(), row.stock, data["trials"],
                             data["stockouts"], data["totalShortfall"]])
        return response
