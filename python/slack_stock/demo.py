"""Dispatch a local fixture. Never expose this test app to a network."""

import argparse
import json
from pathlib import Path
from unittest.mock import patch

from slack_bolt import App
from slack_bolt.authorization import AuthorizeResult
from slack_bolt.request import BoltRequest

from .command import register


def dispatch(database, text, *, team="TDEMO1", user="UDEMO1"):
    def authorize(team_id, user_id):
        return AuthorizeResult(enterprise_id=None, team_id=team_id, user_id=user_id)

    # Only synthetic Socket Mode payloads. No connection or app credentials.
    with patch("os.environ", {}):
        app = App(authorize=authorize, process_before_response=True)
        register(app, database)
        request = BoltRequest(
            mode="socket_mode",
            body={
                "command": "/stock-check",
                "text": text,
                "team_id": team,
                "user_id": user,
                "channel_id": "CDEMO",
            },
        )
        response = app.dispatch(request)
    if response.status != 200:
        raise RuntimeError("Bolt did not acknowledge the command")
    body = json.loads(response.body)
    if body["response_type"] != "ephemeral":
        raise RuntimeError("Expected a private response")
    return body["text"]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database", type=Path)
    parser.add_argument("command", nargs="+")
    args = parser.parse_args()
    print(dispatch(args.database, " ".join(args.command)))
