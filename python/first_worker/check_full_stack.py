"""Run from the reviewed template's backend/ after mounting report_jobs."""

import os
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from uuid import UUID

SCRIPT = Path(__file__).resolve()
OWNER = UUID(int=1)


def check(phase):
    # The parent starts each check in a new interpreter with synthetic settings.
    root = Path.cwd().parent
    if os.environ.get("HOME") != str(root) or os.environ.get("REPORT_DB") != str(root / "jobs.sqlite"):
        raise SystemExit("Run check_full_stack.py without arguments.")
    sys.path.insert(0, str(SCRIPT.parent))
    from fastapi.testclient import TestClient
    from sqlalchemy import event
    from sqlalchemy.engine import Engine

    @event.listens_for(Engine, "do_connect")
    def no_connection(*args, **kwargs):
        raise AssertionError("The test must not connect to the application database.")

    from app.api.deps import get_current_user
    from app.core.config import settings
    from app.main import app

    path = settings.API_V1_STR + "/reports/march"
    user = SimpleNamespace(id=OWNER)
    app.dependency_overrides[get_current_user] = lambda: user
    with TestClient(app) as client:
        if phase == "submit":
            missing = client.get(path)
            assert missing.status_code == 404
            assert missing.headers["cache-control"] == "no-store"
            batch = {"invoices": [50, 75], "payment": 125}
            assert client.post(path, json={**batch, "payment": 126}).status_code == 403
            user.id = UUID(int=2)
            assert client.post(path, json=batch).status_code == 403
            user.id = OWNER
            assert client.post(path, json=batch).status_code == 202
            print("Accepted. Discarding the response body.")
            return

        reply = client.get(path)
        assert reply.status_code == 200
        receipt = reply.json()
        assert receipt["id"] == "march"
        assert receipt["revision"] == "c30f883cd0d825adebbfa73f635be3e89ac3d5fa3bfb42c727e70d6f8bd30407"
        assert receipt["inputSha256"] == "db9a9e44052b8ed579e7166d357fa98fde984fea07fc7d48c1010d4ba6d49879"
        assert receipt["state"] == phase
        if phase == "succeeded":
            assert receipt["result"] == {"minimumInvoices": 2}
        user.id = UUID(int=2)
        assert client.get(path).status_code == 404
        print(f"{phase} (other owner received 404)", receipt.get("result", ""))


def run():
    with TemporaryDirectory() as tmp:
        root = Path(tmp).resolve()
        work = root / "backend"
        work.mkdir()  # The template resolves ../.env from here.
        db = str(root / "jobs.sqlite")
        clean = {"HOME": str(root), "TMPDIR": str(root), "PATH": os.defpath}

        def worker(action):
            subprocess.run(
                [sys.executable, "-EBS", "-m", "report_jobs", action, db],
                env=clean, cwd=SCRIPT.parent, check=True, timeout=30,
            )

        def api(phase):
            env = dict(
                clean, FASTAPI_ENV="development", REPORT_DB=db, PROJECT_NAME="Test",
                FIRST_SUPERUSER="demo@example.com", FIRST_SUPERUSER_PASSWORD="unused",
                SECRET_KEY="synthetic-only", DATABASE_URL="postgresql://demo@127.0.0.1:1/unused",
            )
            if phase == "submit":
                env["REPORT_APPROVED_OWNER"] = str(OWNER)
            subprocess.run(
                [sys.executable, "-IB", str(SCRIPT), phase],
                env=env, cwd=work, check=True, timeout=30,
            )

        worker("init")
        api("submit")
        api("pending")
        worker("work")
        api("succeeded")


if __name__ == "__main__":
    if len(sys.argv) == 1:
        run()
    elif len(sys.argv) == 2 and sys.argv[1] in {"submit", "pending", "succeeded"}:
        check(sys.argv[1])
    else:
        raise SystemExit("Run check_full_stack.py without arguments.")
