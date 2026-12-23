"""Register on an existing synchronous Bolt app with normal Slack verification."""

import re
import sqlite3
from pathlib import Path

from .worker import compare

USAGE = "Try /stock-check compare shelf 275 325 or /stock-check show shelf."


def reply(database, command):
    # These IDs come from the verified Slack envelope, never the command text.
    owner = command.get("team_id"), command.get("user_id")
    if not all(isinstance(value, str) and value.strip() for value in owner):
        return "This command needs a Slack workspace and user."
    text = command.get("text", "")
    if not isinstance(text, str) or len(text) > 80:
        return USAGE
    words = text.split()
    if len(words) < 2 or not re.fullmatch(r"[a-z][a-z0-9-]{0,23}", words[1]):
        return USAGE
    match words:
        case ["show", label]:
            return compare(database, owner, label)
        case ["compare", label, before, after]:
            if all(re.fullmatch(r"[0-9]{1,3}", n) for n in (before, after)):
                if int(before) < int(after) <= 600:
                    return compare(database, owner, label, [int(before), int(after)])
            return "Choose two increasing whole stock levels from 0 to 600."
        case _:
            return USAGE


def register(app, database):
    path = Path(database).resolve()

    @app.command("/stock-check")
    def stock_check(ack, command):
        try:
            text = reply(path, command)
        except (OSError, sqlite3.Error):
            text = "Storage unavailable. Retry the same command with the same name."
        ack(text=text, response_type="ephemeral")
