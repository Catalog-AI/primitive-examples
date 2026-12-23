"""One synthetic shop. No credentials, network client or hosted work."""

import json
import secrets
import sys
from contextlib import closing
from pathlib import Path

import solara

from forecasts import connect, initialize, record_stock
from inventory_api import Stopped, Target
from solara_forecast import Forecast

DATABASE = Path("solara-demo.sqlite")
TARGET = Target("ws_" + "1" * 32, "prj_" + "2" * 32, "ver_" + "3" * 32)


def init():
    DATABASE.touch(mode=0o600, exist_ok=False)
    with closing(connect(DATABASE)) as db:
        initialize(db)
        record_stock(db, 1, 1, 300, TARGET)
        db.execute(
            "CREATE TABLE demo (key TEXT PRIMARY KEY, stock INTEGER, "
            "run TEXT UNIQUE, answer TEXT)"
        )


class LocalJob:
    target = TARGET

    def estimate(self):
        return {"available": True}

    def _submit_prechecked(self, stock, key):
        with closing(connect(DATABASE)) as db:
            created = db.execute(
                "INSERT INTO demo(key, stock, run) VALUES (?, ?, ?) "
                "ON CONFLICT(key) DO NOTHING",
                (key, stock, "run_" + secrets.token_hex(16)),
            )
            if created.rowcount:
                raise Stopped("Simulated lost reply after acceptance")
            job = db.execute("SELECT * FROM demo WHERE key=?", (key,)).fetchone()
            if stock != job["stock"]:
                raise Stopped("Input changed")
            return job["run"]

    def read(self, run):
        with closing(connect(DATABASE)) as db:
            answer = db.execute(
                "SELECT answer FROM demo WHERE run=?", (run,)
            ).fetchone()[0]
        if answer is None:
            return {"status": "queued"}
        return {"status": "succeeded", "output": json.loads(answer)}


def work():
    """Run the seeded demand model from jobs/inventory.ts in another process."""
    if not DATABASE.is_file():
        raise SystemExit("First run python -m solara_demo init")
    with closing(connect(DATABASE)) as db:
        job = db.execute("SELECT * FROM demo WHERE answer IS NULL").fetchone()
        if job is None:
            raise SystemExit("No waiting forecast")
        seed = 41
        count = shortfall = 0
        for _ in range(100_000):
            demand = 0
            for _ in range(30):
                seed = (seed * 48271) % 2147483647
                demand += seed * 21 // 2147483647
            if demand > job["stock"]:
                count += 1
                shortfall += demand - job["stock"]
        result = {"trials": 100000, "stockouts": count, "totalShortfall": shortfall}
        db.execute(
            "UPDATE demo SET answer=? WHERE run=?", (json.dumps(result), job["run"])
        )
        print(result)


@solara.component
def Page():
    if not DATABASE.is_file():
        return solara.Warning("First run python -m solara_demo init")
    with closing(connect(DATABASE)) as db:
        revision = db.execute("SELECT revision FROM stock WHERE item=1").fetchone()[0]
    solara.Info("Local simulation. The first reply is deliberately lost.")
    Forecast(
        DATABASE,
        revision,
        reader=lambda: 1,
        approve=lambda owner, selected, recover: True,
        get_api=LocalJob,
    )


if __name__ == "__main__":
    if sys.argv[1:] == ["init"]:
        init()
    elif sys.argv[1:] == ["work"]:
        work()
    else:
        raise SystemExit("Use python -m solara_demo init or python -m solara_demo work")
