"""Copy into a billing app with immutable, approved InvoiceReview rows."""

import hashlib
import re

from django.conf import settings
from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.shortcuts import get_object_or_404

from django_invoice.backend import REVISION, reviewed_function
from first_worker.app_jobs.jobs import Conflict, Jobs, encode, owner_key

from .models import InvoiceReview


def _batch(review):
    owner_key(review.owner_id)
    if not re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", review.reference):
        raise ValueError("Use a short, opaque review reference.")
    data = review.batch
    if type(data) is not dict or data.keys() != {"invoices", "payment"}:
        raise ValueError("Expected invoices and payment.")
    amounts = data["invoices"]
    if type(amounts) is not list or not 1 <= len(amounts) <= 100:
        raise ValueError("Expected 1 to 100 invoices.")
    if any(type(n) is not int or not 1 <= n <= 250_000 for n in [*amounts, data["payment"]]):
        raise ValueError("Expected whole cents from 1 to 250000.")
    return encode(data)


def _approval(pk, reviewer_id):
    review = get_object_or_404(
        InvoiceReview.objects.select_related("approved_by", "owner"),
        pk=pk, approved_by_id=reviewer_id,
    )
    staff = review.approved_by
    if not (
        staff and staff.is_active and staff.is_staff and review.owner.is_active
        and staff.has_perm("billing.change_invoicereview")
    ):
        raise PermissionDenied
    return review


def queue_approved(pk, reviewer):
    """Call from the staff approval action after saving this exact review."""
    reviewer_id = reviewer.pk
    row = _approval(pk, reviewer_id)
    snapshot = row.owner_id, row.reference, _batch(row)
    queue = Jobs(settings.INVOICE_MATCH_DATABASE)
    reviewed_function()

    def submit():
        current = _approval(pk, reviewer_id)
        if (current.owner_id, current.reference, _batch(current)) != snapshot:
            raise Conflict("Review changed before submission.")
        reviewed_function()
        queue.submit(current.owner_id, current.reference, current.batch)

    transaction.on_commit(submit)


def saved_match(pk, owner):
    """Return the signed-in owner's receipt without enqueueing or running work."""
    review = get_object_or_404(
        InvoiceReview.objects.select_related("owner"),
        pk=pk, owner_id=owner.pk, approved_by__isnull=False,
    )
    if not review.owner.is_active:
        raise PermissionDenied
    receipt = Jobs(settings.INVOICE_MATCH_DATABASE).read(review.owner_id, review.reference)
    if receipt and (
        receipt["revision"] != REVISION
        or receipt["inputSha256"] != hashlib.sha256(_batch(review).encode()).hexdigest()
    ):
        raise Conflict("This receipt belongs to different work.")
    return receipt
