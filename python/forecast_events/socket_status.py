"""Check saved forecasts over a two-way connection, one reply per request.

A buyer with a socket open sends a different revision to compare saved orders.
For a single order start with the existing GET route.

Send the revision as a text message. Each JSON reply includes the revision,
state, stock and any saved result. Once connected, close codes are 1000 for
a normal stop, 1008 for refused access or input, and 1011 for unavailability.

This only reads saved state. Approve with the existing POST, and let your worker
save the result. Closing the socket does not affect either. Limit frame size in
your ASGI server, since it buffers each message before this code sees it.
"""

import logging
import sqlite3
from collections.abc import Awaitable, Callable
from contextlib import closing, suppress
from pathlib import Path
from urllib.parse import urlsplit

from anyio import fail_after, move_on_after, to_thread
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from forecasts import MissingForecast, current

CHECKS = 30  # Replies per connection.
IDLE = 60  # Seconds to wait for each request, including the first.
STEP = 5  # Seconds for each session lookup, send or close.
log = logging.getLogger(__name__)


def forecast_socket(
    database, *, origin: str, session: Callable[[WebSocket], Awaitable[int | None]]
):
    """session returns the signed-in owner ID from server-side state, or None."""
    parsed = urlsplit(origin)
    if (
        parsed.scheme not in {"http", "https"}
        or not parsed.hostname
        or parsed.username is not None
        or "*" in origin
        or origin != f"{parsed.scheme}://{parsed.netloc}"
    ):
        raise ValueError("Pass the exact browser origin, such as https://shop.example")
    routes = APIRouter(prefix="/forecasts")
    uri = Path(database).resolve().as_uri() + "?mode=ro"

    def snapshot(owner, revision):
        with closing(sqlite3.connect(uri, uri=True, timeout=1)) as db:
            db.row_factory = sqlite3.Row
            return current(db, owner, revision)

    async def signed_in(socket):
        with fail_after(STEP):
            owner = await session(socket)
        # bool is an int subclass. A login flag is never an owner ID.
        return owner if type(owner) is int and 0 < owner < 2**63 else None

    async def converse(socket):
        """Return a close code, or None if the browser left."""
        owner = await signed_in(socket)
        if owner is None:
            return 1008
        with fail_after(STEP):
            await socket.accept()
        for _ in range(CHECKS):
            message = None
            with move_on_after(IDLE):
                message = await socket.receive()
            if message is None:
                return 1000
            if message["type"] == "websocket.disconnect":
                return None
            # Signing out or switching accounts ends the connection.
            if await signed_in(socket) != owner:
                return 1008
            revision = message.get("text")
            if not isinstance(revision, str) or len(revision) != 32:
                return 1008
            data = await to_thread.run_sync(snapshot, owner, revision)
            with fail_after(STEP):
                await socket.send_json({"revision": revision, **data})
        return 1000

    @routes.websocket("/socket")
    async def status(socket: WebSocket):
        # Only accept our browser origin. Session checks still apply.
        if socket.headers.getlist("origin") != [origin]:
            with suppress(WebSocketDisconnect), move_on_after(STEP):
                await socket.close(1008)
            return
        try:
            code = await converse(socket)
        except WebSocketDisconnect:
            return
        except MissingForecast:
            code = 1008  # Same reply for malformed, stale and other owners' revisions.
        except Exception as error:  # Fail closed. Details may be private.
            log.warning("Forecast socket unavailable: %s", type(error).__name__)
            code = 1011
        if code is not None:
            with suppress(WebSocketDisconnect), move_on_after(STEP):
                await socket.close(code)

    return routes
