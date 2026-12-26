"""An opt-in development action for billing.InvoiceReview and its existing jobs."""

import sqlite3

from django.conf import settings
from django.contrib import admin
from django.contrib.admin.helpers import ACTION_CHECKBOX_NAME
from django.contrib.auth import get_permission_codename, get_user_model
from django.core.exceptions import ImproperlyConfigured, PermissionDenied
from django.http import HttpResponse, JsonResponse
from import_export import fields, resources, widgets

from django_invoice.backend import REVISION, reviewed_function
from first_worker.app_jobs.jobs import Conflict, Jobs

from .match_csv import MatchCsv
from .match_rows import (
    HEADINGS, LIMIT, Denied, allowed, checked_ids, finish_selected, read_matches, select, verify_csv,
)
from .matches import _batch
from .models import InvoiceReview

PRIVATE = {"Cache-Control": "private, no-store"}


class Counts(resources.Resource):
    review_id = fields.Field(attribute="review_id", widget=widgets.IntegerWidget())
    minimum_invoices = fields.Field(attribute="minimum_invoices", widget=widgets.IntegerWidget())

    class Meta:
        export_order = HEADINGS


def render(rows):
    return verify_csv(Counts().export(rows).csv, rows)


def _queue():
    if not callable(getattr(Jobs, "work_request", None)):
        raise ImproperlyConfigured("Use the local worker from the same checkout as this action.")
    return Jobs(settings.INVOICE_MATCH_DATABASE)


def _selection(staff_id, ids, queryset, *, check_row=None):
    # Both worker and browser use this policy. Add any tenant rules here too.
    staff = get_user_model()._default_manager.get(pk=staff_id)
    if not allowed(staff):
        raise Denied
    # A site may require an extra model permission for its normal exports.
    code = getattr(settings, "IMPORT_EXPORT_EXPORT_PERMISSION_CODE", None)
    if code is not None:
        opts = InvoiceReview._meta
        if not staff.has_perm(f"{opts.app_label}.{get_permission_codename(code, opts)}"):
            raise Denied
    rows = list(queryset.filter(
        pk__in=ids, approved_by_id=staff.pk, owner__is_active=True,
    ).select_related("owner").order_by("pk")[:LIMIT + 1])
    for row in rows:
        if check_row is not None and not check_row(row):
            raise Denied
        _batch(row)  # Reuse the approval helper's limits on integer cents and references.
    return select(staff, ids, rows, REVISION)


def _export(modeladmin, request, queryset):
    if request.method != "POST" or modeladmin.model is not InvoiceReview:
        raise Denied
    ids = checked_ids(
        request.POST.getlist(ACTION_CHECKBOX_NAME), request.POST.get("select_across", "0"),
    )
    if hasattr(modeladmin, "has_export_permission") and not modeladmin.has_export_permission(request):
        raise Denied
    if hasattr(modeladmin, "get_export_queryset"):
        visible = modeladmin.get_export_queryset(request)
        queryset = queryset.filter(pk__in=visible.values("pk"))

    def check_row(row):
        return (modeladmin.has_view_permission(request, row)
                and modeladmin.has_change_permission(request, row))

    selected = _selection(request.user.pk, ids, queryset, check_row=check_row)

    queue = _queue()
    waiting, rows = read_matches(queue, selected)
    if waiting:
        ticket, _ = MatchCsv.objects.get_or_create(
            key=selected.key, defaults={"reviewer_id": request.user.pk, "review_ids": ids},
        )
        if (ticket.reviewer_id != request.user.pk or ticket.review_ids != ids
                or ticket.body is not None):
            raise Conflict
        return JsonResponse({
            "status": "pending", "key": ticket.pk,
            "next": "Ask the operator to finish this key, then export the same reviews.",
        }, status=202, headers=PRIVATE)

    # Already calculated? Return the small file inline, even without an export ticket.
    ticket = MatchCsv.objects.filter(pk=selected.key, reviewer_id=request.user.pk).first()
    body = verify_csv(ticket.body, rows) if ticket and ticket.body is not None else render(rows)
    return HttpResponse(body, content_type="text/csv; charset=utf-8", headers={
        **PRIVATE, "Content-Disposition": 'attachment; filename="invoice-counts.csv"',
    })


@admin.action(permissions=["view"], description="Export my approved invoice counts")
def export_matches(modeladmin, request, queryset):
    try:
        return _export(modeladmin, request, queryset)
    except (Denied, get_user_model().DoesNotExist):
        raise PermissionDenied from None
    except (Conflict, ValueError):
        return JsonResponse({"error": "Check the approvals and receipts."}, status=409, headers=PRIVATE)
    except sqlite3.Error:
        return JsonResponse({"error": "Check the local queue."}, status=503, headers=PRIVATE)


def finish(key):
    """An operator passes one saved key. Never run the oldest job by accident."""
    ticket = MatchCsv.objects.get(pk=key)

    def reload_selection():
        return _selection(ticket.reviewer_id, ticket.review_ids, InvoiceReview.objects)

    queue = _queue()
    if ticket.body is not None:
        selection = reload_selection()
        if selection.key != key:
            raise Conflict
        waiting, rows = read_matches(queue, selection)
        if waiting:
            raise Conflict
        verify_csv(ticket.body, rows)
        return "Already saved"

    reviewed_function()
    rows = finish_selected(queue, key, reload_selection)
    body = render(rows)
    if reload_selection().key != key:
        raise Conflict
    updated = MatchCsv.objects.filter(
        pk=key, reviewer_id=ticket.reviewer_id, review_ids=ticket.review_ids, body=None,
    ).update(body=body)
    if updated != 1:
        raise Conflict
    return "Saved"
