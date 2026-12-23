"""The app creates one immutable stock snapshot per report, before any network call."""

import uuid
from dataclasses import asdict

from django.conf import settings
from django.db import models
from django.utils import timezone


class StockReport(models.Model):
    request_key = models.UUIDField(unique=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    item = models.PositiveIntegerField()
    stock = models.PositiveSmallIntegerField()
    captured = models.DateTimeField(default=timezone.now)
    target = models.JSONField()
    sent = models.DateTimeField(null=True)
    run = models.CharField(max_length=36, unique=True, null=True)
    state = models.CharField(max_length=20, default="ready")
    output = models.JSONField(null=True)

    @classmethod
    def capture(cls, owner, item, stock):
        if type(stock) is not int or not 0 <= stock <= 10000:
            raise ValueError("Use a stock level from 0 to 10000")
        return cls.objects.create(
            owner=owner, item=item, stock=stock, target=asdict(settings.INVENTORY_API.target)
        )
