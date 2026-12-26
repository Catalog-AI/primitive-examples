"""Replay Stockroom JSON, or forecast a week,units CSV. All work stays local."""

import argparse
import io
import json
import os
import re
import stat
from datetime import date
from decimal import Decimal
from pathlib import Path
from zipfile import ZipFile

from .model import calculate

VERSION = "ef4d9c70baadb54b241151c04c29f0f914de7ae6"
SAMPLE = [42, 38, 51, 47, 40, 55, 49, 44, 53, 46, 50, 41]
MAX_BYTES = 16_384
# CSV option defaults and inclusive limits from the SDK.
OPTIONS = {"horizon": (4, 1, 104), "seed": (7, 0, 2**32 - 1), "trials": (5000, 100, 20_000)}


def read_file(path):
    def nonblocking(name, flags):
        return os.open(name, flags | getattr(os, "O_NONBLOCK", 0))

    with open(path, "rb", opener=nonblocking) as source:
        if not stat.S_ISREG(os.fstat(source.fileno()).st_mode):
            raise ValueError
        raw = source.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError
    return raw


def counts(raw):
    lines = re.split(r"\r?\n", raw.decode("utf-8-sig"))
    if lines[-1] == "":
        lines.pop()
    if not 5 <= len(lines) <= 521 or lines[0] != "week,units":
        raise ValueError
    history = []
    previous = None
    for line in lines[1:]:
        if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2},(0|[1-9][0-9]{0,6})", line):
            raise ValueError
        monday = date.fromisoformat(line[:10])
        units = int(line[11:])
        if monday.weekday() or units > 1_000_000 or (previous and (monday - previous).days != 7):
            raise ValueError
        history.append(units)
        previous = monday
    return history


def csv_request(raw, args):
    settings = {}
    for name, (default, lo, hi) in OPTIONS.items():
        (value,) = getattr(args, name) or [str(default)]
        if not re.fullmatch(r"[0-9]{1,10}", value) or not lo <= int(value) <= hi:
            raise ValueError
        settings[name] = int(value)
    return {"history": counts(raw), **settings}


def unique_keys(pairs):
    value = dict(pairs)
    if len(value) != len(pairs):
        raise ValueError
    return value


def forecast(data):
    result = calculate(data)
    cents = result.pop("meanHundredths")
    result["mean"] = Decimal(cents) / 100 if cents % 100 else cents // 100
    return {key: result[key] for key in ("horizon", "trials", "mean", "p10", "p50", "p90")}


def replay(raw):
    record = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_keys, parse_float=Decimal)
    if type(record) is not dict or record.keys() != {"version", "input", "expected"}:
        raise ValueError
    data, expected = record["input"], record["expected"]
    if record["version"] != VERSION or type(data) is not dict or type(expected) is not dict:
        raise ValueError
    if data.keys() != {"history", "horizon", "trials", "seed"} or data["history"] != SAMPLE:
        raise ValueError
    numbers = data["history"] + [data[key] for key in OPTIONS]
    if any(type(n) is not int for n in numbers):
        raise ValueError
    if data["trials"] != 5000 or not 1 <= data["horizon"] <= 12 or not 0 <= data["seed"] < 2**32:
        raise ValueError
    if type(expected.get("mean")) not in (int, Decimal):
        raise ValueError
    if any(type(n) is not int for k, n in expected.items() if k != "mean"):
        raise ValueError
    actual = forecast(data)
    if expected != actual:
        raise ValueError
    return data, actual


def source_file(path):
    if path.resolve(strict=True) != path or not path.is_file():
        raise OSError("Expected a regular project file.")
    return path.read_bytes()


def stage(folder, data, *, fastapi=False):
    # Use the existing trusted one-batch project. Only normalized integers and
    # fixed field names enter model.py, never file paths, dates or source text.
    from first_worker.bundle_batch import FOLDER, ROOT, build

    with ZipFile(io.BytesIO(build())) as batch:
        files = {name.removeprefix(FOLDER): batch.read(name) for name in batch.namelist()}
    source = source_file(ROOT / "stockroom/model.py")
    snapshot = json.dumps(data, sort_keys=True).encode("ascii")
    files["first_worker/model.py"] = source + b"\nINPUT = " + snapshot + b"\n"
    files[".gitignore"] += b"first_worker/model.py\n"
    if fastapi:
        del files["run_batch.py"]  # The API owns the approval session.
        for name in ("first_worker/app.py", "forecast_routes.py"):
            files[name] = source_file(ROOT / name)
        files["README.md"] = source_file(ROOT / "stockroom/FASTAPI.md")
    else:
        files["BATCH.md"] = files.pop("README.md")
        files["README.md"] = (
            b"# Stockroom weekly forecast\n\nReview the counts and code in first_worker/model.py. "
            b"Keep this folder private. Start at [Prepare](BATCH.md#prepare) with this forecast "
            b"in place of the timesheet. Divide meanHundredths by 100 to compare the mean.\n"
        )
    folder.mkdir(mode=0o700)
    (folder / "first_worker").mkdir()
    for name, content in files.items():
        with (folder / name).open("xb") as output:
            output.write(content)


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("file", type=Path)
    for name, (default, lo, hi) in OPTIONS.items():
        help_text = f"CSV only, {lo}–{hi} (default {default})"
        parser.add_argument(f"--{name}", action="append", help=help_text)
    project = parser.add_mutually_exclusive_group()
    project.add_argument("--batch", type=Path, action="append", metavar="DIR",
                         help="Create a private CLI worker folder")
    project.add_argument("--fastapi", type=Path, action="append", metavar="DIR",
                         help="Create a private FastAPI worker folder")
    args = parser.parse_args()
    folders = args.batch or args.fastapi
    if folders and len(folders) != 1:
        parser.error("Choose one new worker folder.")
    try:
        raw = read_file(args.file)
        if args.file.suffix == ".json" and not any(getattr(args, key) for key in OPTIONS):
            data, result = replay(raw)
        elif args.file.suffix == ".csv":
            data = csv_request(raw, args)
            result = None
        else:
            raise ValueError
        if folders:
            stage(folders[0], data, fastapi=bool(args.fastapi))
            print("Created the worker folder. Review README.md and first_worker/model.py.")
            return
        if result is None:
            result = forecast(data)
        print(json.dumps(result, default=float, separators=(",", ":")))
    except FileExistsError:
        parser.error("Choose a new worker folder. Keep any existing project.")
    except (ValueError, ArithmeticError, RecursionError):
        if args.file.suffix == ".json":
            parser.error("Use an unchanged Stockroom replay with matching results and no CSV options.")
        parser.error("Check the CSV settings, header, Monday dates and counts. Max 16384 bytes.")
    except OSError:
        parser.error("Check the file and destination. Do not use an incomplete worker folder.")


if __name__ == "__main__":
    main()
