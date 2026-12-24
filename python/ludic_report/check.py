"""Run the page, the worker and the returning user in separate processes."""

import asyncio
import os
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory


async def visit(phase, database, *previous):
    import httpx

    os.environ["REPORT_DB"] = database
    from report import CHECK, POLL, START, app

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
            assert f'action="{START}"' in page.text and f'hx-post="{START}"' in page.text
            await client.post(START)  # Drop the response.
            pending = (await client.get("/job")).text
            assert f'hx-get="{POLL}"' in pending and f'href="{CHECK}"' in pending
            print(START, POLL, CHECK)
        elif phase == "switched":
            start, poll_url, check_url = previous
            hx = {"HX-Request": "true"}
            assert (await client.post(start)).status_code == 409
            assert (await client.get(check_url)).status_code == 409
            for reply in (
                await client.post(start, headers=hx),
                await client.get(poll_url, headers=hx),
            ):
                assert reply.status_code == 200 and "Server changed" in reply.text
                assert "Start report" not in reply.text and "hx-get" not in reply.text
            assert Path(database).read_bytes() == before
        elif phase == "resume":
            assert "Pending" in page.text
            assert "Pending" in (await client.get(CHECK)).text
            assert f'hx-get="{POLL}"' in poll.text and "Pending" in poll.text
            retry = await client.post(START, headers={"HX-Request": "true"})
            assert "Pending" in retry.text and Path(database).read_bytes() == before
        else:
            assert "Minimum invoices: 2" in page.text
            assert "Minimum invoices: 2" in poll.text and "hx-get" not in poll.text
            retry = await client.post(START)
            assert retry.status_code == 303 and retry.headers["location"] == CHECK
            assert Path(database).read_bytes() == before


def check():
    def run(*args, **options):
        return subprocess.run(
            [sys.executable, "-EB", *args], check=True, timeout=30,
            cwd=Path(__file__).resolve().parent, **options,
        )

    with TemporaryDirectory() as folder:
        db = str(Path(folder).resolve() / "reports.sqlite")
        run("-S", "-m", "report_jobs", "init", db)
        previous = run("check.py", "submit", db, stdout=subprocess.PIPE, text=True)
        other = str(Path(folder).resolve() / "other.sqlite")
        run("-S", "-m", "report_jobs", "init", other)
        run("check.py", "switched", other, *previous.stdout.split())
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
