"""Shared by the admin action and the optional Django Ninja route."""

import csv
import json

from django.http import HttpResponse

from forecasts import _validated_output
from inventory_api import require


def report_csv(rows):
    response = HttpResponse(content_type="text/csv", headers={
        "Content-Disposition": 'attachment; filename="stock-reports.csv"',
        "Cache-Control": "private, no-store",
    })
    writer = csv.writer(response)
    writer.writerow(["item", "captured", "stock", "trials", "stockouts", "shortfall"])
    for row in rows:
        require(row.state == "succeeded")
        data = json.loads(_validated_output(row.output, row.stock))
        writer.writerow([row.item, row.captured.isoformat(), row.stock, data["trials"],
                         data["stockouts"], data["totalShortfall"]])
    return response
