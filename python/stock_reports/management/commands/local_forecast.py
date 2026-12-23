"""One explicitly selected synthetic job, in a local development project only."""

from dataclasses import asdict

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from stock_reports.models import StockReport


class Command(BaseCommand):
    help = "Initialize the demo database or calculate one approved local forecast."

    def add_arguments(self, parser):
        action = parser.add_mutually_exclusive_group(required=True)
        action.add_argument("--init", action="store_true")
        action.add_argument("--report", type=int, metavar="ID")

    def handle(self, *, init, report, **options):
        from first_worker import local

        api = getattr(settings, "INVENTORY_API", None)
        if settings.DEBUG is not True or type(api) is not local.LocalJob:
            raise CommandError("This demo requires DEBUG=True and INVENTORY_API set to LocalJob.")
        if init:
            try:
                local.init(api.database)
            except FileExistsError:
                raise CommandError("Won't overwrite an existing database.") from None
            return "Local forecast database initialized."

        if not api.database.is_file():
            raise CommandError("Missing local forecast database.")
        row = StockReport.objects.filter(pk=report, state="pending").first()
        if not row or not row.run or not row.sent or row.target != asdict(api.target):
            raise CommandError("Select a pending report with a local receipt.")
        receipt = {"key": row.request_key.hex, "stock": row.stock, "run": row.run}
        if local.work(api.database, receipt=receipt) is None:
            raise CommandError("No matching waiting job. Check the report in admin.")
        return f"Saved the result for report {report}. Check the forecast in admin."
