"""Reopen an item's current forecast after a restart. Synthetic shops only."""

import json
import multiprocessing
import secrets
import socket
import tempfile
import time
from contextlib import closing, contextmanager
from http.client import HTTPConnection
from pathlib import Path
from urllib.parse import urljoin

import uvicorn
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import RedirectResponse
from first_worker import local
from forecast_routes import forecast_routes
from forecasts import connect, record_stock


def include_item_link(app, database, *, reader):
    """Use the same signed-in owner dependency as the forecast router."""

    @app.get("/items/{item}/forecast", status_code=303, response_class=RedirectResponse)
    def reopen(item: int, owner: int = Depends(reader)):
        headers = {"Cache-Control": "private, no-store"}
        if type(owner) is not int or not 0 < owner < 2**63:
            raise HTTPException(401, headers=headers)
        if not 0 < item < 2**63:
            raise HTTPException(404, headers=headers)
        with closing(connect(database)) as db:
            row = db.execute(
                "SELECT revision FROM stock WHERE owner=? AND item=?", (owner, item)
            ).fetchone()
        if row is None:
            raise HTTPException(404, headers=headers)
        # Both routes share a prefix. The destination verifies ownership again.
        return RedirectResponse(
            "../../forecasts/" + row["revision"], status_code=303, headers=headers
        )


def serve(listener, database, readers, approved):
    # Disposable test identities. Use your app's own authentication and approval.
    def reader(request: Request):
        owner = readers.get(request.headers.get("Authorization"))
        if owner is None:
            raise HTTPException(401)
        return owner

    def approver(revision: str, owner: int = Depends(reader)):
        if (owner, revision) != approved:
            raise HTTPException(403)
        return owner

    app = FastAPI(openapi_url=None)
    include_item_link(app, database, reader=reader)
    routes = forecast_routes(
        database, local.LocalJob(database), reader=reader, approver=approver
    )
    app.include_router(routes)
    config = uvicorn.Config(app, log_level="error", access_log=False, ws="none")
    uvicorn.Server(config).run(sockets=[listener])


@contextmanager
def server(database, approved=None):
    sessions = {owner: "Bearer " + secrets.token_urlsafe() for owner in (1, 2)}
    readers = {session: owner for owner, session in sessions.items()}
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        listener.listen()
        address = listener.getsockname()
        process = multiprocessing.get_context("spawn").Process(
            target=serve, args=(listener, database, readers, approved), daemon=True
        )
        process.start()

    def request(owner, path, expected, method="GET"):
        with closing(HTTPConnection(*address, timeout=15)) as client:
            client.request(method, path, headers={"Authorization": sessions[owner]})
            response = client.getresponse()
            body = response.read()
            assert response.status == expected
            assert response.getheader("Cache-Control") == "private, no-store"
            location = response.getheader("Location")
            if expected == 202:
                assert response.getheader("Retry-After") == "5"
            target = urljoin(path, location) if location else None
            return target, json.loads(body) if body else None

    try:
        yield request
    finally:
        process.terminate()
        process.join(5)
        if process.is_alive():
            process.kill()
            process.join()
        process.close()


def run(database):
    revision = local.init(database)
    item = "/items/1/forecast"
    with server(database, approved=(1, revision)) as request:
        path, _ = request(1, item, 303)
        assert path == "/forecasts/" + revision
        saved, data = request(1, path, 202, "POST")
        assert saved == path and data["state"] == "pending"
        next_check = time.monotonic() + 5

    print("Shop 1 approved one forecast. The API stopped before pickup.")
    local.work(database, revision)
    with server(database) as request:
        request(2, item, 404)
        reopened, _ = request(1, item, 303)
        assert reopened == saved
        time.sleep(max(0, next_check - time.monotonic()))
        _, data = request(1, reopened, 200)
        assert data["state"] == "succeeded" and data["result"]["stockouts"] == 49415
        request(2, reopened, 404)
        print("Shop 1 reopened 49,415 stockout months. Shop 2 got 404.")

        # A trusted write transfers the same item without changing its quantity.
        with closing(connect(database)) as db:
            record_stock(db, owner=2, item=1, units=300, target=local.TARGET)
        request(1, item, 404)
        for owner in (1, 2):
            request(owner, reopened, 404)
        fresh, _ = request(2, item, 303)
        _, data = request(2, fresh, 200)
        assert fresh != saved and data == {"state": "ready", "stock": 300}
        print("After transfer, shop 2 sees a fresh revision. The old link returns 404.")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O to keep the checks enabled.")
    with tempfile.TemporaryDirectory() as folder:
        run(Path(folder) / "shop.sqlite")
