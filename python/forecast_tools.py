"""Pydantic AI tools for one app-selected inventory revision."""

import sqlite3
from contextlib import closing
from dataclasses import dataclass
from pathlib import Path

from pydantic_ai import (
    Agent,
    CallDeferred,
    DeferredToolRequests,
    DeferredToolResults,
    RunContext,
)

from forecasts import MissingForecast, connect, current, start
from inventory_api import Inventory


@dataclass(frozen=True)
class Selection:
    database: Path
    owner: int
    revision: str
    share_counts: bool = False


def forecast_status(ctx: RunContext[Selection]) -> dict:
    """Read the last observed forecast state. This does not contact the worker."""
    selected = ctx.deps
    uri = selected.database.resolve().as_uri() + "?mode=ro"
    # Sync tools can run on another thread. Open this connection inside the tool.
    with closing(sqlite3.connect(uri, uri=True)) as db:
        db.row_factory = sqlite3.Row
        try:
            row = current(db, selected.owner, selected.revision)
        except MissingForecast:
            return {"state": "unavailable"}
    summary = {"state": row["state"]}
    if selected.share_counts and row["state"] == "succeeded":
        summary["stockouts"] = row["result"]["stockouts"]
        summary["trials"] = row["result"]["trials"]
    return summary


def request_forecast(ctx: RunContext[Selection]) -> dict:
    """Ask the app to review a new forecast. Never retry an uncertain submission."""
    summary = forecast_status(ctx)
    if summary["state"] == "ready":
        raise CallDeferred(metadata={"revision": ctx.deps.revision})
    return summary


requester = Agent(
    deps_type=Selection,
    tools=[request_forecast],
    output_type=[str, DeferredToolRequests],
)
reader = Agent(deps_type=Selection, tools=[forecast_status])


def resolve_request(
    pending: DeferredToolRequests,
    selected: Selection,
    api: Inventory,
    *,
    approved_revision: str | None,
) -> DeferredToolResults:
    """App code only. Pass None to decline or the exact revision reviewed by the owner."""
    (call,) = pending.calls
    if (
        pending.approvals
        or call.tool_name != "request_forecast"
        or call.args_as_dict()
        or pending.metadata.get(call.tool_call_id) != {"revision": selected.revision}
    ):
        raise ValueError("Expected one request for the selected forecast")

    state = "declined"
    if approved_revision is not None:
        if approved_revision != selected.revision:
            raise ValueError("Review the selected forecast again")
        with closing(connect(selected.database)) as db:
            state = current(db, selected.owner, approved_revision)["state"]
            if state == "ready":
                state = start(
                    db, api, selected.owner, approved_revision, retry_unconfirmed=False
                )["state"]
    return pending.build_results(calls={call.tool_call_id: {"state": state}})
