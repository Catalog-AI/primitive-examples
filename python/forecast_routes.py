"""Mount on an existing app. Supply both authorization checks from your app."""

from contextlib import closing
from urllib.parse import quote

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from fastapi.responses import JSONResponse
from forecasts import MissingForecast, connect, refresh, start
from inventory_api import Inventory, Stopped

ACCEPTED = {
    "description": "Accepted. GET Location after Retry-After seconds. Repeat only "
    "while a reply includes Retry-After, and set a deadline. Do not POST again.",
    "headers": {
        "Location": {
            "description": "Origin-relative path of the status endpoint.",
            "schema": {"type": "string", "format": "uri-reference"},
        },
        "Retry-After": {
            "description": "Suggested seconds before the next GET.",
            "schema": {"type": "integer"},
        },
    },
    "content": {"application/json": {"example": {"state": "pending", "stock": 300}}},
}


def _public_path(scope):
    """Path of this matched route, including mounts. Ignores Host and query."""
    root, path = scope.get("root_path", "").rstrip("/"), scope["path"]
    if not path.startswith(root + "/"):
        path = root + path  # A proxy removed the configured prefix.
    # One leading slash: "//name" would point to another host.
    return quote("/" + path.lstrip("/"))


def forecast_routes(database, api: Inventory, *, reader, approver, on_accepted=None):
    routes = APIRouter(prefix="/forecasts")
    headers = {"Cache-Control": "private, no-store"}

    def respond(operation, owner, revision):
        try:
            with closing(connect(database)) as db:
                data = operation(db, api, owner, revision)
        except MissingForecast:
            return JSONResponse({"error": "Forecast not found"}, 404, headers)
        except Stopped:
            return JSONResponse(
                {"error": "Forecast not confirmed. Check Runs and project settings."},
                409,
                headers,
            )
        if data["state"] != "pending":
            return JSONResponse(data, 200, headers)
        code = 202 if operation is start else 200
        return JSONResponse(data, code, {**headers, "Retry-After": "5"})

    # Synchronous routes keep blocking SQLite and HTTP calls off the event loop.
    @routes.post("/{revision}", responses={202: ACCEPTED})
    def submit(
        request: Request,
        revision: str,
        tasks: BackgroundTasks,
        owner: int = Depends(approver),
    ):
        response = respond(start, owner, revision)
        if response.status_code == 202:
            # The status route below is GET on this same path.
            response.headers["Location"] = _public_path(request.scope)
            # A repeated POST can also return 202. The callback must tolerate repeats.
            if on_accepted is not None:
                tasks.add_task(on_accepted, revision)
        return response

    @routes.get("/{revision}")
    def status(revision: str, owner: int = Depends(reader)):
        return respond(refresh, owner, revision)

    return routes
