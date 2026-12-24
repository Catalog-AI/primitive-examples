"""One local shop. The browser can request work or check it, never run it."""

import sqlite3
import sys
import time
from pathlib import Path

from first_worker import local
from inventory_api import Stopped

DATABASE = Path("gradio-stock.sqlite").resolve()
MARGINS = {"$1": 1, "$5": 5, "$10": 10}


def report(forecast, margin):
    state = forecast["state"]
    if state == "ready":
        return "Ready. Queue the forecast to approve one local calculation."
    if state == "pending":
        return "Pending. After the worker finishes, check again or reopen this page."
    if state == "unconfirmed":
        return "Unconfirmed. Inspect the saved request before doing anything else."
    if state != "succeeded":
        return f"Forecast ended with state {state}."
    answer = forecast["result"]
    months = answer["trials"]
    missed = answer["totalShortfall"]
    loss = missed * MARGINS[margin] / months
    return (
        f"Ran out of stock in {answer['stockouts']:,} of {months:,} months.\n"
        f"{missed:,} missed sales in total. At {margin} each, "
        f"the average lost margin was ${loss:,.2f} per month."
    )


def callbacks(database, revision):
    # Only the display assumption comes from the page. Both buttons use
    # the revision chosen when the server started, even across tabs.
    def handle(margin, *, approve=False):
        if not isinstance(margin, str) or margin not in MARGINS:
            return "Choose a margin per missed sale."
        try:
            if approve:
                local.approve(database, revision)
            return report(local.status(database, revision), margin)
        except (Stopped, OSError, sqlite3.Error):
            return "Could not confirm this forecast. Check the local database."

    def queue(margin):
        return handle(margin, approve=True)

    def check(margin):
        return handle(margin)

    return queue, check


def build(database, revision):
    import gradio as gr

    queue, check = callbacks(database, revision)
    with gr.Blocks(analytics_enabled=False) as demo:
        gr.Markdown("# Will 300 units last the month?\nOne shared synthetic shop.")
        margin = gr.Radio(list(MARGINS), value="$5", label="Margin per missed sale")
        result = gr.Textbox(label="Saved forecast", interactive=False, lines=3)
        request = gr.Button("Queue one forecast", variant="primary")
        refresh = gr.Button("Check saved forecast")
        # Serialize the UI callbacks. Calculation runs in another process.
        options = {
            "inputs": margin,
            "outputs": result,
            "concurrency_id": "forecast",
            "concurrency_limit": 1,
            "api_visibility": "private",
        }
        demo.load(check, **options)
        request.click(queue, **options)
        refresh.click(check, **options)
        margin.input(check, **options)
    return demo


def work(database, revision, *, watch=False):
    if watch:
        deadline = time.monotonic() + 60
        print("Waiting up to 60 seconds for approval.", file=sys.stderr, flush=True)
    while True:
        forecast = local.status(database, revision)
        if not watch:
            break
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            print("Wait expired. No work started. Check the forecast.", file=sys.stderr)
            raise SystemExit(3)
        # Approval saves intent and the receipt in separate transactions.
        # Only a confirmed request may be picked up.
        if forecast["state"] not in ("ready", "unconfirmed"):
            break
        time.sleep(min(0.5, remaining))
    if forecast["state"] == "pending":
        local.work(database, revision)
        forecast = local.status(database, revision)
    return forecast


def main():
    match sys.argv[1:]:
        case ["prepare"]:
            print(local.init(DATABASE))
        case [action, revision] if action in ("work", "watch"):
            forecast = work(DATABASE, revision, watch=action == "watch")
            if forecast["state"] != "succeeded":
                raise SystemExit(report(forecast, "$5"))
            print(report(forecast, "$5"))
        case ["serve", revision]:
            local.status(DATABASE, revision)  # Validate before opening a listener.
            build(DATABASE, revision).launch(
                server_name="127.0.0.1",
                share=False,
                run_history=False,
                footer_links=[],
                enable_monitoring=False,
                mcp_server=False,
                ssr_mode=False,
                blocked_paths=[
                    str(DATABASE) + suffix
                    for suffix in ("", "-journal", "-wal", "-shm")
                ],
            )
        case _:
            raise SystemExit("Use prepare, serve REVISION, work REVISION or watch REVISION.")


if __name__ == "__main__":
    try:
        main()
    except (Stopped, OSError, sqlite3.Error) as error:
        raise SystemExit(str(error)) from None
