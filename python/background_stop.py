# /// script
# requires-python = ">=3.11,<3.15"
# dependencies = [
#     "primitive-fastapi-forecast-demo @ https://github.com/primitivesystemsdev/examples/releases/download/python-worker-7a792edf/primitive_fastapi_forecast_demo-0.0.4-py3-none-any.whl#sha256=e206f96f260eebabd980bd18f210cf0a29a7c01328be5a2234241b1a58fc210f",
# ]
# ///
"""Run `uv run --script background_stop.py` on macOS or Linux.

From a checkout with FastAPI and Uvicorn installed, you can also run
python -EB python/background_stop.py.

Only synthetic requests on private Unix sockets. For each case we kill a
disposable child once, after reading HTTP 202 and before it can save a result.
"""
import sys

if __name__ == "__main__" and not sys.flags.safe_path:
    # Prefer installed modules when a saved script has a name like socket.py.
    sys.path.append(sys.path.pop(0))

import json
import os
import signal
import socket
import sqlite3
import subprocess
import time
from contextlib import chdir, closing, contextmanager
from http.client import HTTPConnection
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace

from first_worker import __main__ as cli
from first_worker import local

PAUSED = Path("paused")
ANSWER = Path("result.json")
ADDRESS = "demo.sock"
PYTHON = [sys.executable, "-SB" if sys.flags.no_site else "-B"]


def wait(check):
    deadline = time.monotonic() + 15
    while not check():
        if time.monotonic() >= deadline:
            raise TimeoutError("Demo did not reach the expected step")
        time.sleep(0.02)


class Listener(socket.socket):
    """Let the real CLI use a private socket. Its session port goes unused."""

    def __init__(self):
        super().__init__(socket.AF_UNIX)

    def bind(self, address):
        super().bind(ADDRESS)

    def getsockname(self):
        return ("local", 0)


class Client(HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX)
        self.sock.settimeout(10)
        self.sock.connect(ADDRESS)


def serve(saved):
    import uvicorn
    from fastapi import BackgroundTasks, FastAPI, HTTPException

    calculate = local.calculate

    def paused(stock):
        assert stock == 300
        PAUSED.touch()  # Test barrier only. No input or request ID is recorded.
        wait(Path("release").exists)  # This test never releases the callback.
        return calculate(stock)

    local.calculate = paused
    if saved:
        cli.socket = SimpleNamespace(socket=Listener)
        sys.argv = ["first_worker", "serve", "--background-tasks"]
        cli.main()
        return

    app = FastAPI(openapi_url=None)

    def finish():
        ANSWER.write_text(json.dumps(local.calculate(300)))

    @app.post("/forecast", status_code=202)
    def approve(tasks: BackgroundTasks):
        tasks.add_task(finish)
        return {"state": "pending", "stock": 300}

    @app.get("/forecast")
    def read():
        if not ANSWER.exists():
            raise HTTPException(404, "No saved result")
        return {"state": "succeeded", "result": json.loads(ANSWER.read_text())}

    config = uvicorn.Config(app, ws="none", access_log=False, proxy_headers=False)
    with Listener() as listener:
        listener.bind(None)
        listener.listen()
        uvicorn.Server(config).run(sockets=[listener])


def ready():
    # A bound socket alone does not mean that the CLI has rotated its local grants.
    with closing(Client("local")) as client:
        try:
            client.request("HEAD", "/")
        except (FileNotFoundError, ConnectionRefusedError):
            return False
        return client.getresponse().status == 404


@contextmanager
def api(saved):
    # Load this file by path, whatever its name. __main__ does not run in the child.
    code = f"import runpy, sys\nrunpy.run_path(sys.argv[1])['serve']({saved})"
    child = subprocess.Popen([*PYTHON, "-c", code, __file__], stdout=subprocess.DEVNULL)
    try:
        wait(lambda: child.poll() is not None or ready())
        assert child.poll() is None
        yield child
    finally:
        if child.poll() is None:
            child.terminate()
        try:
            child.wait(timeout=10)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait()
            raise
        Path(ADDRESS).unlink(missing_ok=True)


def request(method, path, expected):
    headers = {}
    if path != "/forecast":
        with closing(sqlite3.connect("file:first-worker.sqlite?mode=ro", uri=True)) as db:
            revision, reader, approver = db.execute(
                "SELECT revision, reader, approver FROM demo_session"
            ).fetchone()
        path = path or "/forecasts/" + revision
        assert path == "/forecasts/" + revision
        headers["Authorization"] = "Bearer " + reader
        if method == "POST":
            headers["X-Approve"] = approver
    with closing(Client("local")) as client:
        client.request(method, path, headers=headers)
        response = client.getresponse()
        data = json.loads(response.read())
        print(method, response.status, data, flush=True)
        assert response.status == expected
        if path != "/forecast" and method == "POST":
            assert response.getheader("Location") == path
            assert response.getheader("Retry-After") == "5"
        return path, data


def compare(saved):
    print("Saved request" if saved else "Callback only", flush=True)
    with api(saved) as child:
        path, info = request("POST", None if saved else "/forecast", 202)
        assert info == {"state": "pending", "stock": 300}
        retry = time.monotonic() + 5
        wait(PAUSED.exists)
        child.kill()
        assert child.wait(timeout=10) == -signal.SIGKILL
    PAUSED.unlink()
    with api(saved):
        if saved:
            time.sleep(max(0, retry - time.monotonic()))
        _, info = request("GET", path, 200 if saved else 404)
        if saved:
            assert info == {"state": "pending", "stock": 300}
        else:
            assert info == {"detail": "No saved result"}
        retry = time.monotonic() + 5
    assert not PAUSED.exists()
    if saved:
        print("Running the worker with FastAPI stopped", flush=True)
        answer = subprocess.check_output([*PYTHON, "-m", "first_worker", "work"], timeout=15)
        result = json.loads(answer)
        assert result == {"trials": 100000, "stockouts": 49415, "totalShortfall": 1319085}
        with api(saved):
            time.sleep(max(0, retry - time.monotonic()))
            _, info = request("GET", path, 200)
            assert info["state"] == "succeeded" and info["result"] == result
            assert not PAUSED.exists()


if __name__ == "__main__":
    if os.name != "posix" or not __debug__:
        sys.exit("Use macOS/Linux with assertions enabled.")
    # Children use the same first_worker as this process: the checkout or the wheel.
    root = str(Path(local.__file__).resolve().parents[1])
    # A -S checkout can supply dependencies on PYTHONPATH. Respect -E and -I.
    extra = None if sys.flags.ignore_environment else os.getenv("PYTHONPATH")
    os.environ["PYTHONPATH"] = os.pathsep.join(filter(None, [root, extra]))
    for durable in (False, True):
        with TemporaryDirectory() as folder, chdir(folder):
            compare(durable)
    print("Only the saved request survived the stop. A separate worker finished it.")
