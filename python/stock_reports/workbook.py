"""Optional Excel download. Needs django-import-export[xlsx] 4.x."""

import json
from io import BytesIO
from types import SimpleNamespace

from django.contrib import admin, messages
from django.http import HttpResponse
from import_export import fields, resources, widgets
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill

from forecasts import _validated_output
from inventory_api import Stopped, require

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _number(name):
    return fields.Field(attribute=name, widget=widgets.IntegerWidget(coerce_to_string=False))


class ReportResource(resources.Resource):
    """Accepts only the checked values from _checked, never model instances."""

    item = _number("item")
    captured = fields.Field(attribute="captured", widget=widgets.CharWidget())
    stock = _number("stock")
    trials = _number("trials")
    stockouts = _number("stockouts")
    shortfall = _number("shortfall")

    class Meta:
        export_order = ("item", "captured", "stock", "trials", "stockouts", "shortfall")


def _workbook(data):
    book = Workbook()
    sheet = book.active
    sheet.title = "Stock reports"
    sheet.append(data.headers)
    for row in data:
        sheet.append(row)

    sheet.freeze_panes = "A2"
    sheet.auto_filter.ref = sheet.dimensions
    for cell in sheet[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="174E4A")
        sheet.column_dimensions[cell.column_letter].width = 20
    sheet.column_dimensions["B"].width = 40  # Include the time zone and fractional seconds.
    sheet.row_dimensions[1].height = 22
    for row in sheet.iter_rows(min_row=2, min_col=3):
        for cell in row:
            cell.number_format = "#,##0"
    output = BytesIO()
    book.save(output)
    return output.getvalue()


def _exact(*numbers):
    # Excel keeps 15 significant digits. type() also rejects booleans.
    require(all(type(n) is int and 0 <= n < 10**15 for n in numbers))


def _checked(row):
    require(row.state == "succeeded")
    _exact(row.item, row.stock)
    data = json.loads(_validated_output(row.output, row.stock))
    _exact(data["trials"], data["stockouts"], data["totalShortfall"])
    return SimpleNamespace(
        item=row.item, captured=row.captured.isoformat(), stock=row.stock,
        trials=data["trials"], stockouts=data["stockouts"], shortfall=data["totalShortfall"],
    )


@admin.action(permissions=["view"], description="Download completed forecasts as Excel")
def download_workbook(modeladmin, request, queryset):
    rows = modeladmin.selected(request, queryset)
    try:
        checked = [_checked(row) for row in rows]  # One bad row refuses the whole selection.
    except Stopped:
        modeladmin.message_user(request, "Select completed reports only.", messages.ERROR)
        return
    dataset = ReportResource().export(checked)
    return HttpResponse(_workbook(dataset), content_type=XLSX, headers={
        "Content-Disposition": 'attachment; filename="stock-reports.xlsx"',
        "Cache-Control": "private, no-store",
    })
