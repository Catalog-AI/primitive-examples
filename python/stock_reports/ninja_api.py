"""Download a saved report. Only the admin actions contact the Jobs API."""

from typing import Literal

from django.http import Http404, HttpResponse
from django.shortcuts import get_object_or_404
from ninja import Router, Schema, Status
from ninja.security import django_auth

from inventory_api import Stopped

from .csv_response import report_csv
from .models import StockReport

router = Router(auth=django_auth)


class StockReportPending(Schema):
    state: Literal["pending"]


class StockReportUnavailable(Schema):
    state: Literal["ready", "unconfirmed", "failed", "cancelled", "timed_out", "invalid"]


@router.get(
    "/{report_id}/download",
    response={202: StockReportPending, 409: StockReportUnavailable},
    openapi_extra={
        "responses": {
            200: {
                "description": "Completed stock report",
                "content": {"text/csv": {"schema": {"type": "string", "format": "binary"}}},
            }
        }
    },
)
def download(request, report_id: int, response: HttpResponse):
    user = request.auth
    if not user.is_active or not user.is_staff:
        raise Http404
    if not (
        user.has_perm("stock_reports.view_stockreport")
        or user.has_perm("stock_reports.change_stockreport")
    ):
        raise Http404

    row = get_object_or_404(StockReport, pk=report_id, owner=user)
    response["Cache-Control"] = "private, no-store"
    if row.state == "pending" and row.run:
        return Status(202, {"state": row.state})
    if row.state in ("ready", "unconfirmed", "failed", "cancelled", "timed_out"):
        return Status(409, {"state": row.state})
    try:
        return report_csv([row])
    except Stopped:
        return Status(409, {"state": "invalid"})
