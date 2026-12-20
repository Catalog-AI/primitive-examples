"""Mount on an existing app. Supply both authorization checks from your app."""

from contextlib import closing

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from forecasts import MissingForecast, connect, refresh, start
from inventory_api import Inventory, Stopped


def forecast_routes(database, api: Inventory, *, reader, approver):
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
        code = 202 if operation is start and data["state"] == "pending" else 200
        return JSONResponse(data, code, headers)

    # Synchronous routes keep blocking SQLite and HTTP calls off the event loop.
    @routes.post("/{revision}")
    def submit(revision: str, owner: int = Depends(approver)):
        return respond(start, owner, revision)

    @routes.get("/{revision}")
    def status(revision: str, owner: int = Depends(reader)):
        return respond(refresh, owner, revision)

    return routes
