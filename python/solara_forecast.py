"""Server-side Solara panel for a saved inventory revision."""

from contextlib import closing

import solara
from solara.lab import use_task

from forecasts import MissingForecast, connect, current, refresh, start
from inventory_api import Stopped

ACTIONS = {
    "ready": "Start forecast",
    "unconfirmed": "Recover receipt",
    "pending": "Check result",
}


@solara.component
def Forecast(database, revision, *, reader, approve, get_api):
    """Resolve the signed-in user and spending permission on the server.

    approve(owner, revision, recovering) must authorize this specific request.
    get_api() returns the server's Inventory client for this shop.
    """

    def dispatch(expected_owner, selected, action):
        try:
            owner = reader()
            if owner != expected_owner or revision != selected:
                return False
            with closing(connect(database)) as db:
                if current(db, owner, selected)["state"] != action:
                    return False  # Another tab has advanced the receipt.
                if action == "pending":
                    refresh(db, get_api(), owner, selected)
                elif action in ("ready", "unconfirmed"):
                    recover = action == "unconfirmed"
                    if approve(owner, selected, recover) is not True:
                        return False
                    start(db, get_api(), owner, selected, retry_unconfirmed=recover)
            return True
        except Stopped:
            return False

    # A mount must never authorize or repeat a request.
    task = use_task(dispatch, dependencies=None, raise_error=False)
    busy = task.pending
    with solara.Column() as panel:
        try:
            owner = reader()
            with closing(connect(database)) as db:
                saved = current(db, owner, revision)
        except MissingForecast:
            solara.Warning("Forecast unavailable")
            return panel

        state = saved["state"]
        solara.Text(f"Stock: {saved['stock']} units")
        if state == "succeeded":
            answer = saved["result"]
            solara.Success(
                f"Stock ran out in {answer['stockouts']:,} of {answer['trials']:,} months."
            )
        elif state not in ACTIONS:
            solara.Warning(f"Forecast ended: {state}")
        elif busy:
            solara.Text("Checking the forecast…")
        else:
            if task.error or (task.finished and task.value is False):
                solara.Warning("Action incomplete. Check permissions and run history.")
            if state == "unconfirmed":
                solara.Warning(
                    "Missing receipt. Recovery repeats the same request. "
                    "It can start work if the first request never arrived."
                )
            solara.Button(
                ACTIONS[state], on_click=lambda: task(owner, revision, state)
            ).key(state)
    return panel
