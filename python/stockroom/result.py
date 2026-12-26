"""Save just the six weekly totals from one completed local calculation."""

import argparse
import json
import sqlite3
from contextlib import closing
from pathlib import Path

# The receipt checks are standard-library only. No PDF is built.
from forecast_pdf.forecast_pdf import snapshot
from inventory_api import Stopped


def saved_result(project, revision):
    path = project.resolve(strict=True) / "calculation.sqlite"
    if not revision or path.is_symlink() or not path.is_file():
        raise ValueError
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        db.row_factory = sqlite3.Row
        db.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, 16384)
        db.execute("BEGIN")
        _, _, summary = snapshot(db, revision)

    result = json.loads(summary).get("result")
    fields = {"horizon", "trials", "meanHundredths", "p10", "p50", "p90"}
    if not isinstance(result, dict) or set(result) != fields:
        raise ValueError
    if any(type(n) is not int for n in result.values()):
        raise ValueError
    limit = result["horizon"] * 1_000_000
    if not (
        1 <= result["horizon"] <= 104 and 100 <= result["trials"] <= 20_000
        and 0 <= result["p10"] <= result["p50"] <= result["p90"] <= limit
        and 0 <= result["meanHundredths"] <= limit * 100
    ):
        raise ValueError
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", type=Path)
    parser.add_argument("revision", help="The revision you approved")
    parser.add_argument("folder", type=Path, help="A new private viewer folder")
    args = parser.parse_args()
    try:
        result = saved_result(args.project, args.revision)
        args.folder.mkdir(mode=0o700)
        temp = args.folder / "result.tmp"
        with temp.open("x", encoding="ascii") as file:
            print(json.dumps(result, sort_keys=True), file=file)
        temp.rename(args.folder / "result.json")
    except FileExistsError:
        parser.error("Choose a new viewer folder. Keep the existing report.")
    except (OSError, sqlite3.Error, Stopped, ValueError, RecursionError):
        parser.error("Check the original project, approved revision and completed weekly result.")
    print("Saved result.json. Keep the original project private.")


if __name__ == "__main__":
    main()
