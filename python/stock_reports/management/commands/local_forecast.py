"""One explicitly selected synthetic job, in a local development project only."""

import json
import sqlite3
from contextlib import closing
from dataclasses import asdict

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from forecasts import _validated_output
from inventory_api import Stopped
from stock_reports.models import StockReport


def _status(database, receipt):
    from first_worker import local

    # Reading by run alone wouldn't check the approved request key and stock.
    with closing(sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        job = db.execute(
            "SELECT answer FROM demo WHERE key=:key AND run=:run AND stock=:stock", receipt
        ).fetchone()
        if job is None:
            raise CommandError("No matching local receipt. Check the project and report.")
        if job[0] is None:
            local.check_calculation(db)
            return "No result saved. Use --report only if no worker is running for this ID."

    # A completed result can still be read after the calculation changes.
    try:
        _validated_output(json.loads(job[0]), receipt["stock"])
    except (Stopped, ValueError, TypeError, RecursionError):
        raise CommandError("Invalid saved forecast. Check the local jobs database.") from None
    return "Result saved. Choose 'Check one forecast without submitting' in admin."


class Command(BaseCommand):
    help = "Initialize the demo database, calculate a pending forecast or check its local receipt."

    def add_arguments(self, parser):
        action = parser.add_mutually_exclusive_group(required=True)
        action.add_argument("--init", action="store_true")
        action.add_argument("--report", type=int, metavar="ID")
        action.add_argument(
            "--status", type=int, metavar="ID", help="Check a pending report without running it."
        )

    def handle(self, *, init, report, status, **options):
        from first_worker import local

        api = getattr(settings, "INVENTORY_API", None)
        if settings.DEBUG is not True or type(api) is not local.LocalJob:
            raise CommandError("This demo requires DEBUG=True and INVENTORY_API set to LocalJob.")
        if init:
            try:
                local.init(api.database)
            except FileExistsError:
                raise CommandError("Won't overwrite an existing database.") from None
            except local.CalculationChanged as error:
                raise CommandError(str(error)) from None
            return "Local forecast database initialized."

        if not api.database.is_file():
            raise CommandError("Missing local forecast database.")
        selected = status if status is not None else report
        row = StockReport.objects.filter(pk=selected, state="pending").first()
        if not row or not row.run or not row.sent or row.target != asdict(api.target):
            raise CommandError("Select a pending report with a local receipt.")
        receipt = {"key": row.request_key.hex, "stock": row.stock, "run": row.run}
        try:
            if status is not None:
                return _status(api.database, receipt)
            if local.work(api.database, receipt=receipt) is None:
                raise CommandError("No matching waiting job. Try --status with this ID.")
        except local.CalculationChanged as error:
            raise CommandError(str(error)) from None
        except sqlite3.Error:
            raise CommandError("Could not access the local jobs database.") from None
        return f"Saved the result for report {report}. Check the forecast in admin."
