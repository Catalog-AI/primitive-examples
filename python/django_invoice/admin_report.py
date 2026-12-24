"""Two opt-in actions for a project's existing immutable invoice approvals."""

import sqlite3

from django.contrib import admin, messages
from django.contrib.admin.helpers import ACTION_CHECKBOX_NAME
from django.contrib.auth import get_user_model
from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.http import JsonResponse
from django.tasks.exceptions import TaskException, TaskResultDoesNotExist

from first_worker.app_jobs.jobs import encode

from .backend import BATCH, KEY
from .tasks import match


def reviewed(row, user):
    reviewer = match.get_backend().options.get("REVIEWER_PK")
    if not (
        user.is_active and user.is_staff and type(reviewer) is type(user.pk)
        and row.owner_id == row.approved_by_id == user.pk == reviewer
        and row.reference == KEY
    ):
        raise PermissionDenied
    try:
        if encode(row.batch) != BATCH:
            raise PermissionDenied
    except (TypeError, ValueError):
        raise PermissionDenied from None


def selected(request, queryset):
    ids = request.POST.getlist(ACTION_CHECKBOX_NAME)
    if request.POST.get("select_across", "0") != "0" or len(ids) != 1:
        raise PermissionDenied
    row = queryset.first()
    if row is None or str(row.pk) != ids[0]:
        raise PermissionDenied
    reviewed(row, request.user)
    return row


@admin.action(permissions=["change"], description="Queue my approved invoice match")
@transaction.atomic
def queue_match(modeladmin, request, queryset):
    row = selected(request, queryset)
    if not modeladmin.has_change_permission(request, row):
        raise PermissionDenied
    pk, owner_id = row.pk, request.user.pk
    model = modeladmin.model

    def after_commit():
        # Don't rely on cached permissions, a stale row or request data.
        users = get_user_model()
        try:
            owner = users._default_manager.get(pk=owner_id)
            current = model._default_manager.get(pk=pk)
            reviewed(current, owner)
            opts = model._meta
            if not owner.has_perm(f"{opts.app_label}.change_{opts.model_name}"):
                raise PermissionDenied
            match.enqueue(current.batch)
        except (
            users.DoesNotExist, model.DoesNotExist, PermissionDenied,
            TaskException, sqlite3.Error,
        ):
            modeladmin.message_user(request, "Unconfirmed. Check the saved match.", messages.ERROR)

    transaction.on_commit(after_commit)


@admin.action(permissions=["view"], description="Read my saved invoice match")
def read_match(modeladmin, request, queryset):
    row = selected(request, queryset)
    if not modeladmin.has_view_permission(request, row):
        raise PermissionDenied
    headers = {"Cache-Control": "private, no-store"}
    try:
        result = match.get_result(row.reference)
    except TaskResultDoesNotExist:
        return JsonResponse({"error": "No saved match"}, status=404, headers=headers)
    except (TaskException, sqlite3.Error):
        return JsonResponse({"error": "Cannot verify this match"}, status=503, headers=headers)
    data = {"id": result.id, "status": result.status}
    if result.is_finished:
        data["result"] = result.return_value
    return JsonResponse(data, headers=headers)
