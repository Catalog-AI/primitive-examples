"""Import MatchCsv at the end of billing/models.py before making migrations."""

from django.conf import settings
from django.db import models


class MatchCsv(models.Model):
    key = models.CharField(primary_key=True, max_length=64)
    reviewer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    review_ids = models.JSONField()
    body = models.TextField(null=True)

    class Meta:
        default_permissions = ()
        permissions = [("export_matchcsv", "Can export approved invoice counts")]
