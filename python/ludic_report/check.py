"""Run the page, the worker and the returning user in separate processes."""

import asyncio
import os
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory


async def visit(phase, database):
    import httpx

    os.environ["REPORT_DB"] = database
    from report import app

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test", trust_env=False
    ) as client:
        before = Path(database).read_bytes()
        page = await client.get("/")
        poll = await client.get("/job")
        assert poll.status_code == 200 and Path(database).read_bytes() == before
        assert page.status_code == 200
        assert page.headers["cache-control"] == "private, no-store"
        if phase == "submit":
            assert "Start report" in page.text
            assert 'action="/start"' in poll.text
            await client.post("/start")  # Drop the response and exit.
        elif phase == "resume":
            assert "Pending" in page.text
            assert 'hx-get="/job"' in poll.text and "Pending" in poll.text
            retry = await client.post("/start", headers={"HX-Request": "true"})
            assert "Pending" in retry.text and Path(database).read_bytes() == before
        else:
            assert "Minimum invoices: 2" in page.text
            assert "Minimum invoices: 2" in poll.text and "hx-get" not in poll.text
            retry = await client.post("/start")
            assert retry.status_code == 303 and retry.headers["location"] == "/"
            assert Path(database).read_bytes() == before


def check():
    def run(*args):
        subprocess.run(
            [sys.executable, "-EB", *args], check=True, timeout=30,
            cwd=Path(__file__).resolve().parent,
        )

    with TemporaryDirectory() as folder:
        db = str(Path(folder).resolve() / "reports.sqlite")
        run("-S", "-m", "report_jobs", "init", db)
        run("check.py", "submit", db)
        run("check.py", "resume", db)
        run("-S", "-m", "report_jobs", "work", db)
        run("check.py", "read", db)
        print("Recovered after restart. Minimum invoices: 2")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O so the checks execute.")
    if len(sys.argv) == 1:
        check()
    else:
        asyncio.run(visit(*sys.argv[1:]))
