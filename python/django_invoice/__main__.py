"""Run the synthetic Django caller. Only --approve-demo may enqueue."""

import argparse
import json
import sqlite3
from pathlib import Path

import django
from django.conf import settings
from django.tasks.exceptions import InvalidTask, TaskResultDoesNotExist, TaskResultMismatch

from .backend import BATCH, KEY


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database", type=Path, help="Absolute path of the initialized queue.")
    parser.add_argument(
        "--approve-demo", action="store_true",
        help="Approve owner 1's march-close calculation for invoices 50,75 and payment 125.",
    )
    args = parser.parse_args()
    settings.configure(TASKS={
        "invoices": {
            "BACKEND": "django_invoice.backend.InvoiceBackend",
            "OPTIONS": {"DATABASE": args.database, "APPROVE_DEMO": args.approve_demo},
        },
    })
    django.setup()

    if not args.database.is_absolute():
        parser.error("Use the same absolute database path as the worker.")
    try:
        from .tasks import match

        if args.approve_demo:
            result = match.enqueue(json.loads(BATCH))
        else:
            result = match.get_result(KEY)
    except TaskResultDoesNotExist:
        raise SystemExit("No saved march-close request in this queue.") from None
    except (InvalidTask, TaskResultMismatch) as exc:
        raise SystemExit(str(exc)) from None
    except sqlite3.Error:
        raise SystemExit("Queue unavailable. Check the original path and read again.") from None
    print(result.id, result.status)
    if result.is_finished:
        print(json.dumps(result.return_value))


if __name__ == "__main__":
    main()
