"""Run a real 100,000-trial local forecast behind a Pydantic AI deferred tool.

Run each step separately from python/. REV is the revision that prepare prints.

    python -B local_chat.py prepare DB
    python -B local_chat.py approve DB REV
    python -BS local_chat.py work DB REV
    python -B local_chat.py refresh DB REV
    python -B local_chat.py read DB REV --share-counts

The data is synthetic and the chats use TestModel, never a live model. Each
command plays one app role for local owner 1. There is no authentication.

Chat reports the last saved state, so finished work stays pending until refresh.
An unconfirmed request is never resent. A restored database knows only what it
had saved at the time of the copy.
"""

import argparse
import json
import sqlite3
import sys
from pathlib import Path

from first_worker import local
from inventory_api import Stopped

OWNER = 1  # local.init creates its synthetic shop for this owner.
COMMANDS = {
    "prepare": "create a new synthetic database and print its revision",
    "approve": "approve this exact revision as the owner, without calculating it",
    "decline": "decline a ready request, without cancelling one already sent",
    "work": "calculate this revision once if its confirmed job is waiting",
    "refresh": "let the app save the worker's current status",
    "read": "ask a new read-only chat for the last saved status",
}


def request(selected, *, approved_revision):
    """Ask in chat, then let the app resolve the deferred call and resume the chat."""
    from pydantic_ai import DeferredToolRequests
    from pydantic_ai.models.test import TestModel

    from forecast_tools import requester, resolve_request

    chat = requester.run_sync("Forecast this item", deps=selected, model=TestModel())
    # Only a ready revision defers. Any other state comes straight back.
    if isinstance(chat.output, DeferredToolRequests):
        resolved = resolve_request(
            chat.output,
            selected,
            local.LocalJob(selected.database),
            approved_revision=approved_revision,
        )
        chat = requester.run_sync(
            message_history=chat.all_messages(),
            deferred_tool_results=resolved,
            deps=selected,
            model=TestModel(),
        )
    return json.loads(chat.output)["request_forecast"]


def read(selected):
    """Start a new chat whose only tool reads saved status."""
    from pydantic_ai.models.test import TestModel

    from forecast_tools import reader

    chat = reader.run_sync("Is it done?", deps=selected, model=TestModel())
    return json.loads(chat.output)["forecast_status"]


def run(args):
    database, revision = args.database, args.revision
    # Some shared code opens SQLite in a mode that creates missing files.
    if not database.is_file():
        raise FileNotFoundError(f"No database at {database}. Run prepare first.")
    if args.command == "work":
        # False means no confirmed job was waiting or another worker saved first.
        return {"saved": local.work(database, revision) is not None}
    if args.command == "refresh":
        return {"state": local.status(database, revision)["state"]}

    # Only chat commands need Pydantic AI. The worker uses the standard library.
    from pydantic_ai import models

    from forecast_tools import Selection

    with models.override_allow_model_requests(False):
        if args.command == "read":
            return read(Selection(database, OWNER, revision, args.share_counts))
        # Only the explicit approve command supplies a reviewed revision.
        approved = revision if args.command == "approve" else None
        return request(Selection(database, OWNER, revision), approved_revision=approved)


def parse_args():
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    commands = parser.add_subparsers(dest="command", required=True)
    for name, text in COMMANDS.items():
        command = commands.add_parser(name, help=text, description=text)
        command.add_argument("database", metavar="DB", type=Path)
        if name != "prepare":
            command.add_argument("revision", metavar="REV")
        if name == "read":
            command.add_argument(
                "--share-counts",
                action="store_true",
                help="also share stockouts and trials with the chat",
            )
    return parser.parse_args()


def main():
    args = parse_args()
    try:
        if args.command == "prepare":
            print(local.init(args.database))
        else:
            print(json.dumps(run(args)))
    except (OSError, sqlite3.OperationalError, Stopped) as error:
        # Expected file, database and forecast errors. Anything else keeps its traceback.
        sys.exit(f"{type(error).__name__} {error}")


if __name__ == "__main__":
    main()
