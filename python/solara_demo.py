"""One synthetic shop. No credentials, network client or hosted work."""

import sys
from contextlib import closing
from pathlib import Path

import solara

from first_worker import local
from forecasts import connect
from solara_forecast import Forecast

DATABASE = Path("solara-demo.sqlite")


def init():
    local.init(DATABASE)


def work():
    if not DATABASE.is_file():
        raise SystemExit("First run python -m solara_demo init")
    print(local.work(DATABASE))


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
        get_api=lambda: local.LocalJob(DATABASE, lose_reply=True),
    )


if __name__ == "__main__":
    if sys.argv[1:] == ["init"]:
        init()
    elif sys.argv[1:] == ["work"]:
        work()
    else:
        raise SystemExit("Use python -m solara_demo init or python -m solara_demo work")
