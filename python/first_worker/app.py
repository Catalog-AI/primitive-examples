"""Loopback demo for one shop. Replace both grants with app authorization."""

from fastapi import Depends, FastAPI, HTTPException, Request

from forecast_routes import forecast_routes

from .local import LocalJob


def create_app(database, approved_revision, read_token, approval_token):
    def reader(request: Request):
        if request.headers.get("Authorization") != "Bearer " + read_token:
            raise HTTPException(401)
        return 1  # Synthetic shop, never an ID supplied by the caller.

    def approver(request: Request, revision: str, owner: int = Depends(reader)):
        if (
            request.headers.get("X-Approve") != approval_token
            or revision != approved_revision
        ):
            raise HTTPException(403)
        return owner

    app = FastAPI(openapi_url=None)
    app.include_router(
        forecast_routes(database, LocalJob(database), reader=reader, approver=approver)
    )
    return app
