"""Resume one paused Pydantic AI run after the chat process exits.

The model calls forecast_status and request_forecast in one step. The read
completes, the request defers, and the process ends. A later process feeds the
owner's decision into the saved history, so the read is not repeated.

Run from this directory. Synthetic data only, no network or real model.

    python -BS local_chat.py prepare demo.db        # prints REV
    python -B paused_forecast.py ask demo.db REV
    python -B paused_forecast.py approve demo.db REV    # or decline
    python -BS local_chat.py work demo.db REV     # separate worker
"""

import argparse
import sqlite3
from contextlib import closing
from pathlib import Path

from pydantic import TypeAdapter
from pydantic_ai import Agent, DeferredToolRequests, models
from pydantic_ai.messages import (
    ModelMessagesTypeAdapter,
    ToolCallPart,
    ToolReturnPart,
    UserPromptPart,
)
from pydantic_ai.models.test import TestModel

from first_worker.local import LocalJob
from forecast_tools import Selection, forecast_status, request_forecast, resolve_request
from forecasts import connect, current
from inventory_api import Stopped

OWNER = 1  # A real app takes this from the signed-in session.
# The history includes the question, so this demo accepts no user text.
QUESTION = "Check the forecast and request one if needed."
PENDING = TypeAdapter(DeferredToolRequests)
TABLE = """CREATE TABLE IF NOT EXISTS paused_runs (
    revision TEXT PRIMARY KEY, owner INTEGER NOT NULL, call_id TEXT NOT NULL,
    pending TEXT NOT NULL, messages TEXT NOT NULL, decision TEXT
)"""

agent = Agent(
    deps_type=Selection,
    tools=[forecast_status, request_forecast],
    output_type=[str, DeferredToolRequests],
)


def open_db(path):
    if not path.is_file():
        raise FileNotFoundError(path)
    return connect(path)


def pending_id(pending, messages, revision):
    """Accept exactly the two calls and one completed read in this demo."""
    (call,) = pending.calls
    prompt, response, results = messages
    (question,) = prompt.parts
    status, request = response.parts
    (answer,) = results.parts
    if not (
        isinstance(question, UserPromptPart)
        and question.content == QUESTION
        and isinstance(status, ToolCallPart)
        and status.tool_name == "forecast_status"
        and not status.args_as_dict()
        and isinstance(answer, ToolReturnPart)
        and answer.tool_name == status.tool_name
        and answer.tool_call_id == status.tool_call_id
        and answer.content == {"state": "ready"}
        and isinstance(request, ToolCallPart)
        and request == call
        and call.tool_name == "request_forecast"
        and call.tool_call_id != status.tool_call_id
        and not call.args_as_dict()
        and not pending.approvals
        and pending.metadata.get(call.tool_call_id) == {"revision": revision}
    ):
        raise ValueError("History does not match the pending forecast")
    return call.tool_call_id


def ask(selected):
    key = (selected.revision, selected.owner)
    with closing(open_db(selected.database)) as db:
        current(db, selected.owner, selected.revision)  # Stops on a wrong revision.
        db.execute(TABLE)
        query = "SELECT 1 FROM paused_runs WHERE revision=? AND owner=?"
        if db.execute(query, key).fetchone():
            raise Stopped("This revision already has a paused run.")

    run = agent.run_sync(QUESTION, deps=selected, model=TestModel())
    if not isinstance(run.output, DeferredToolRequests):
        raise Stopped("This forecast already has a request. Check its status.")
    call_id = pending_id(run.output, run.all_messages(), selected.revision)
    pending = PENDING.dump_json(run.output).decode()
    messages = run.all_messages_json().decode()
    with closing(open_db(selected.database)) as db:
        saved = db.execute(
            "INSERT INTO paused_runs VALUES (?,?,?,?,?,NULL) ON CONFLICT DO NOTHING",
            (*key, call_id, pending, messages),
        )
        if not saved.rowcount:
            raise Stopped("Another process already paused this revision.")
    return "The status read is saved. Approve or decline the selected forecast."


def decide(selected, decision):
    """Check the saved run and record one decision in a short transaction."""
    if decision not in ("approve", "decline"):
        raise ValueError("Choose approve or decline")
    key = (selected.revision, selected.owner)
    with closing(open_db(selected.database)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        state = current(db, selected.owner, selected.revision)["state"]
        row = db.execute(
            "SELECT * FROM paused_runs WHERE revision=? AND owner=?", key
        ).fetchone()
        if row is None:
            raise Stopped("No paused run for this revision. Run ask first.")
        if row["decision"] not in (None, decision):
            raise Stopped(f"The recorded decision is {row['decision']}.")
        if decision == "decline" and state != "ready":
            raise Stopped("This forecast was already sent. It cannot be declined.")
        pending = PENDING.validate_json(row["pending"])
        messages = ModelMessagesTypeAdapter.validate_json(row["messages"])
        if pending_id(pending, messages, selected.revision) != row["call_id"]:
            raise ValueError("Saved call ID does not match")
        db.execute(
            "UPDATE paused_runs SET decision=? WHERE revision=? AND owner=?",
            (decision, *key),
        )
    return pending, messages


def resume(selected, decision):
    pending, messages = decide(selected, decision)
    # On a repeat, this reads the saved job state and never sends a second time.
    results = resolve_request(
        pending,
        selected,
        LocalJob(selected.database),
        approved_revision=selected.revision if decision == "approve" else None,
    )
    run = agent.run_sync(
        message_history=messages,
        deferred_tool_results=results,
        deps=selected,
        model=TestModel(),
    )
    if not isinstance(run.output, str):
        raise Stopped("The model asked again. This demo allows one pause.")
    return run.output  # TestModel returns both tool results as JSON.


def main():
    parser = argparse.ArgumentParser(description="Pause and resume one forecast chat.")
    parser.add_argument("command", choices=("ask", "approve", "decline"))
    parser.add_argument("database", type=Path)
    parser.add_argument("revision")
    args = parser.parse_args()
    selected = Selection(args.database, OWNER, args.revision)
    try:
        with models.override_allow_model_requests(False):
            asking = args.command == "ask"
            print(ask(selected) if asking else resume(selected, args.command))
    except Stopped as error:
        parser.exit(1, f"{error}\n")
    except (OSError, sqlite3.Error):
        parser.exit(1, "Database error. Check the path and that ask has run.\n")
    except ValueError:
        parser.exit(1, "The saved run does not match this request.\n")


if __name__ == "__main__":
    main()
