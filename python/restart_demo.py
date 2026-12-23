"""A disposable FastAPI server, two restarts and one simulated inventory run."""

import json
import multiprocessing
import socket
import tempfile
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing, contextmanager
from http.client import HTTPConnection
from pathlib import Path
from queue import Queue
from typing import Literal
from unittest.mock import patch

import uvicorn
from fastapi import BackgroundTasks, FastAPI
from forecast_routes import forecast_routes
from forecasts import connect, initialize, record_stock
from test_forecasts import ANSWER, RUN, TARGET, Fixture

TIMEOUT = 15


def serve(listener, database, channel):
    # Keep the existing adapter, including receipt validation. Only the
    # simulated service in the parent survives the app process.
    fixture = Fixture()

    def exchange(*args):
        channel.send(args)
        if not channel.poll(TIMEOUT):
            raise TimeoutError
        reply = channel.recv()
        if reply is None:
            raise ConnectionResetError("Lost submission reply")
        return reply

    fixture.exchange = exchange
    app = FastAPI()

    def write_notice(label):
        if label == "interrupted":
            channel.send("before write")
            channel.recv()  # Test barrier. The supervisor stops this process here.
        (database.parent / label).write_text("sent")
        channel.send("written")

    @app.post("/notice/{label}", status_code=202)
    def notice(label: Literal["quick", "interrupted"], tasks: BackgroundTasks):
        tasks.add_task(write_notice, label)
        return {"state": "accepted"}

    # Fixed synthetic shop only. Never use these permissions in a real app.
    def owner():
        return 9

    app.include_router(
        forecast_routes(database, fixture.api, reader=owner, approver=owner)
    )
    with patch("http.client.HTTPSConnection", fixture.connection):
        config = uvicorn.Config(app, log_level="error", lifespan="off", ws="none")
        uvicorn.Server(config).run(sockets=[listener])


def respond(service, channel, notices):
    # One sequential client. The parent owns the accepted requests and balance.
    while True:
        try:
            call = channel.recv()
        except EOFError:
            return
        if isinstance(call, str):
            notices.put(call)
            continue
        try:
            channel.send(service.exchange(*call))
        except ConnectionResetError:
            channel.send(None)


@contextmanager
def server(database, service):
    notices = Queue()
    ctx = multiprocessing.get_context("spawn")
    parent, child = ctx.Pipe()
    with parent, child, socket.socket() as listener, ThreadPoolExecutor(1) as pool:
        listener.bind(("127.0.0.1", 0))
        listener.listen()
        address = listener.getsockname()
        process = ctx.Process(
            target=serve, args=(listener, database, child), daemon=True
        )
        process.start()
        child.close()
        relay = pool.submit(respond, service, parent, notices)

        def request(method, path, expected):
            with closing(HTTPConnection(*address, timeout=TIMEOUT)) as client:
                client.request(method, path)
                reply = client.getresponse()
                data = json.loads(reply.read())
            if reply.status != expected:
                raise AssertionError(
                    f"{method} expected {expected}, got {reply.status}"
                )
            return data

        try:
            yield request, notices
        finally:
            # Abruptly stop only our disposable child, never an existing server.
            process.kill()
            process.join(TIMEOUT)
            relay.result(TIMEOUT)
            process.close()


def run(directory):
    service = Fixture()
    service.drop = True
    database = directory / "shop.db"
    with closing(connect(database)) as db:
        initialize(db)
        revision = record_stock(db, 9, 37, 300, TARGET)
    path = "/forecasts/" + revision

    with server(database, service) as (request, notices):
        request("POST", "/notice/quick", 202)
        assert notices.get(timeout=TIMEOUT) == "written"
        request("POST", path, 409)
        assert len(service.accepted) == len(service.requests) == 1
        assert service.usage["availableSeconds"] == 0
        print("The forecast was accepted. FastAPI returned 409 after the lost reply.")
        request("POST", "/notice/interrupted", 202)
        assert notices.get(timeout=TIMEOUT) == "before write"

    assert (directory / "quick").read_text() == "sent"
    assert not (directory / "interrupted").exists()
    print("Both notices returned 202. Only the quick background task wrote its file.")

    with server(database, service) as (request, _):
        before = len(service.calls)
        assert request("GET", path, 200)["state"] == "unconfirmed"
        assert len(service.calls) == before
        print("After restart 1, GET found the unconfirmed request without submitting.")
        # This is explicit approval in a simulation. Never retry automatically.
        assert request("POST", path, 202)["state"] == "pending"
        assert len(service.requests) == 2 and len(service.accepted) == 1
        assert service.requests[0] == service.requests[1]
        print("Same key and input. Two approved POSTs, one simulated run.")

    with server(database, service) as (request, _):
        before = len(service.calls)
        result = request("GET", path, 200)
        assert service.calls[before:] == [("GET", "/v1/me"), ("GET", "/v1/runs/" + RUN)]
        assert result == {"state": "succeeded", "stock": 300, "result": ANSWER}
        assert len(service.requests) == 2
        print("After restart 2, GET used the saved receipt to read the forecast.")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O to keep the checks enabled.")
    with tempfile.TemporaryDirectory() as temp:
        run(Path(temp))
