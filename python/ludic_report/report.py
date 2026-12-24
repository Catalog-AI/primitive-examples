"""One local user, one reviewed settlement, one durable request."""

import hashlib
import os
import sqlite3
from pathlib import Path
from uuid import uuid4

from ludic.html import (
    a, body, button, div, form, h1, head, html, p, progress, script, title,
)
from ludic.web import LudicApp, LudicResponse, Request
from ludic.web.responses import FileResponse, PlainTextResponse, RedirectResponse

from report_jobs.jobs import Conflict, Jobs, encode

app = LudicApp()
jobs = Jobs(os.environ["REPORT_DB"])
OWNER, KEY = 1, "settlement-1"
BATCH = {"payment": 14000, "invoices": [8000, 6000, 4000, 8000]}
REVISION = "c30f883cd0d825adebbfa73f635be3e89ac3d5fa3bfb42c727e70d6f8bd30407"
DIGEST = hashlib.sha256(encode(BATCH).encode()).hexdigest()
PRIVATE = {"Cache-Control": "private, no-store"}
# A tab can outlive the local server and its choice of REPORT_DB.
VIEW = uuid4().hex
START = f"/start?view={VIEW}"
POLL = f"/job?view={VIEW}"
CHECK = f"/?view={VIEW}"
HTMX = Path(__file__).with_name("htmx.min.js")
HAS_HTMX = HTMX.is_file()


def unavailable():
    return PlainTextResponse(
        "Receipt uncertain. Check REPORT_DB and reopen /.", status_code=503, headers=PRIVATE
    )


app.add_exception_handler(sqlite3.Error, unavailable)


def changed(request):
    # htmx swaps a successful response. Replace the old form or poller.
    return LudicResponse(
        p("Server changed. Check the original REPORT_DB before reopening /.", role="status"),
        status_code=200 if request.headers.get("HX-Request") == "true" else 409,
        headers=PRIVATE,
    )


def panel():
    if jobs.revision != REVISION:
        return p("Restore the reviewed calculation.")
    receipt = jobs.read(OWNER, KEY)
    if receipt is None:
        return form(
            button("Start report", type="submit"),
            action=START, method="post", hx_post=START,
            hx_target="this", hx_swap="outerHTML",
        )
    if receipt["revision"] != REVISION or receipt["inputSha256"] != DIGEST:
        return p("This receipt belongs to a different report. Check the queue.")
    if receipt["state"] == "pending":
        return div(
            progress(aria_label="Settlement report"),
            p("Pending. Run the worker, then check again.", role="status"),
            a("Check again", href=CHECK),
            hx_get=POLL, hx_trigger="every 2s", hx_swap="outerHTML",
        )
    count = receipt["result"]["minimumInvoices"]
    return p(t"Minimum invoices: {count}", role="status")


@app.get("/")
def index(request: Request):
    if request.query_params.get("view", VIEW) != VIEW:
        return changed(request)
    scripts = [script(src="/htmx.min.js", defer=True)] if HAS_HTMX else []
    page = html(
        head(title("Settlement report"), *scripts),
        body(
            h1("Settlement report"),
            p("Invoices: $80, $60, $40 and $80. How few could explain a $140 payment?"),
            panel(),
        ),
        lang="en",
    )
    return LudicResponse(page, headers=PRIVATE)


@app.get("/job")
def status(request: Request):
    # A direct GET is still a receipt check. Polls must identify their page.
    default = None if request.headers.get("HX-Request") == "true" else VIEW
    if request.query_params.get("view", default) != VIEW:
        return changed(request)
    return LudicResponse(panel(), headers=PRIVATE)


@app.post("/start")
def start(request: Request):
    if request.query_params.get("view") != VIEW:
        return changed(request)
    # The button approves only the fixed batch. No job fields come from the request.
    if jobs.revision != REVISION:
        return PlainTextResponse("Restore the reviewed calculation.", status_code=409)
    try:
        jobs.submit(OWNER, KEY, BATCH)
    except Conflict:
        return PlainTextResponse("Different report under this key.", status_code=409)
    if request.headers.get("HX-Request") == "true":
        return status(request)
    return RedirectResponse(CHECK, status_code=303)


if HAS_HTMX:

    @app.get("/htmx.min.js")
    def library():
        return FileResponse(HTMX)
