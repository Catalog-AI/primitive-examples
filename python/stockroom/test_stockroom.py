"""Run with python3 -EBS -m unittest stockroom.test_stockroom from python/."""

import json
import os
import sqlite3
import subprocess
import sys
import unittest
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory

from .__main__ import SAMPLE, VERSION, counts, replay

HERE = Path(__file__).resolve().parent
CSV = HERE / "weeks.csv"
# Published weekly-counts.test.mts vectors for the sample, including its original seed.
FOUR = dict(horizon=4, trials=5000, mean=185.32, p10=171, p50=185, p90=199)
TEN = dict(horizon=10, trials=5000, mean=462.94, p10=442, p50=463, p90=484)


def browser(expected):
    data = dict(history=SAMPLE, horizon=expected["horizon"], trials=5000, seed=7)
    return dict(version=VERSION, input=data, expected=expected.copy())


class StockroomTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(self.enterContext(TemporaryDirectory()))

    def command(self, *args, cwd=HERE.parent, fail=False):
        p = subprocess.run([sys.executable, "-EBS", *args], cwd=cwd,
                           text=True, capture_output=True, timeout=10)
        if fail:
            self.assertNotEqual(p.returncode, 0)
            self.assertEqual(p.stdout, "")
            self.assertNotIn("Traceback", p.stderr)
            self.assertNotIn("PRIVATE", p.stderr)
        else:
            self.assertEqual(p.returncode, 0, p.stderr)
        return p.stdout.strip()

    def test_both_formats_match_the_sdk(self):
        file = self.tmp / "forecast-replay.json"
        for expected in FOUR, TEN:
            file.write_text(json.dumps(browser(expected)))
            self.assertEqual(json.loads(self.command("-m", "stockroom", file)), expected)
            extra = [] if expected == FOUR else ["--horizon", "10"]
            self.assertEqual(json.loads(self.command("-m", "stockroom", CSV, *extra)), expected)
        custom = self.command(
            "-m", "stockroom", CSV, "--horizon", "8", "--seed", "0", "--trials", "100"
        )
        self.assertEqual(json.loads(custom)["p90"], 384)

    def test_reject_changed_or_ambiguous_replays(self):
        for field in FOUR:
            data = browser(FOUR)
            data["expected"][field] += 1
            with self.assertRaises(ValueError):
                replay(json.dumps(data).encode())
        raw = json.dumps(browser(FOUR)).encode()
        for bad in (raw.replace(b'"seed": 7', b'"seed": 8, "seed": 7'),
                    raw.replace(b'"seed": 7', b'"seed": true'),
                    raw.replace(b'42, 38', b'42, 37'), raw.replace(b'5000', b'5001'),
                    raw.replace(VERSION.encode(), b'other'), b'{"extra":0,' + raw[1:]):
            with self.assertRaises(ValueError):
                replay(bad)

    def test_strict_week_boundaries(self):
        raw = CSV.read_bytes().replace(b"\r\n", b"\n")
        windows = b"\xef\xbb\xbf" + raw.rstrip().replace(b"\n", b"\r\n")
        self.assertEqual(counts(windows), SAMPLE)
        for old, new in [(b"units", b"count"), (b"01-12", b"01-05"), (b"01-12", b"01-13"),
                         (b"02-02", b"02-30"), (b"2026-01-12,38\n", b""),
                         (b",38", b",038"), (b",38", b",1000001"), (b",38", b",\xff")]:
            with self.assertRaises(ValueError):
                counts(raw.replace(old, new))
        with self.assertRaises(ValueError):
            counts(raw + b"\n")

    def test_history_bounds(self):
        first = date(2016, 2, 29)
        rows = [f"{first + timedelta(weeks=i)},1000000" for i in range(521)]
        for length in (3, 4, 520, 521):
            sample = ("week,units\n" + "\n".join(rows[:length])).encode()
            if length in (4, 520):
                self.assertEqual(counts(sample), [1_000_000] * length)
            else:
                with self.assertRaises(ValueError):
                    counts(sample)

    def test_reject_invalid_settings(self):
        for flags in (("--seed", "4294967296"), ("--trials", "99"), ("--horizon", "105"),
                      ("--horizon", "2", "--horizon", "3")):
            self.command("-m", "stockroom", CSV, *flags, fail=True)

    def test_failed_reads_never_stage_a_batch(self):
        file, folder = self.tmp / "PRIVATE.json", self.tmp / "batch"
        file.write_bytes(json.dumps(browser(FOUR)).encode().ljust(16385))
        self.command("-m", "stockroom", file, "--batch", folder, fail=True)
        file.write_text(json.dumps(browser(FOUR)))
        self.command("-m", "stockroom", file, "--horizon", "10", "--batch", folder, fail=True)
        if hasattr(os, "mkfifo"):
            fifo = self.tmp / "PRIVATE.csv"
            os.mkfifo(fifo)
            self.command("-m", "stockroom", fifo, "--batch", folder, fail=True)
        self.assertFalse(folder.exists())

    def test_fastapi_rejects_invalid_input_and_multiple_destinations(self):
        csv, folder = self.tmp / "PRIVATE.csv", self.tmp / "new"
        csv.write_text("week,units\n2026-03-02,1\n")
        self.command("-m", "stockroom", csv, "--fastapi", folder, fail=True)
        for flag in ("--fastapi", "--batch"):
            self.command("-m", "stockroom", CSV, "--fastapi", folder, flag, folder, fail=True)
        self.assertFalse(folder.exists())

    def test_batch_runs_without_the_download(self):
        file, folder = self.tmp / "forecast-replay.json", self.tmp / "project"
        file.write_text(json.dumps(browser(TEN)))
        self.command("-m", "stockroom", file, "--batch", folder)
        file.unlink()
        revision = self.command("run_batch.py", "prepare", cwd=folder)
        self.command("-m", "stockroom", CSV, "--batch", folder, fail=True)
        for action, state in (("status", "ready"), ("approve", "pending"),
                              ("work", "succeeded"), ("status", "succeeded")):
            reply = json.loads(self.command("run_batch.py", action, revision, cwd=folder))
            self.assertEqual((reply["state"], reply["revision"]), (state, revision))
        result = reply["result"]
        result["mean"] = result.pop("meanHundredths") / 100
        self.assertEqual(result, TEN)

    def test_export_only_the_saved_weekly_answer(self):
        job, report = self.tmp / "PRIVATE app", self.tmp / "viewer"
        self.command("-m", "stockroom", CSV, "--horizon", "10", "--batch", job)
        revision = self.command("run_batch.py", "prepare", cwd=job)
        self.command("run_batch.py", "approve", revision, cwd=job)
        export = ("-m", "stockroom.result", job, revision, report)
        database = job / "calculation.sqlite"
        pending = database.read_bytes()
        self.command(*export, fail=True)
        self.assertFalse(report.exists())
        self.assertEqual(database.read_bytes(), pending)

        saved = json.loads(self.command("run_batch.py", "work", revision, cwd=job))
        complete = database.read_bytes()
        self.command(*export)
        self.assertEqual([file.name for file in report.iterdir()], ["result.json"])
        result = (report / "result.json").read_bytes()
        self.assertEqual(json.loads(result), saved["result"])
        self.command(*export, fail=True)
        self.assertEqual((report / "result.json").read_bytes(), result)
        self.assertEqual(database.read_bytes(), complete)

        # A FastAPI project also pins the current revision in its session.
        other = self.tmp / "other"
        with closing(sqlite3.connect(database, isolation_level=None)) as db:
            db.execute("CREATE TABLE demo_session AS SELECT 'changed' AS revision")
            self.command(*export[:-1], other, fail=True)
            db.execute("UPDATE demo_session SET revision=?", (revision,))
            self.command(*export[:-1], self.tmp / "session")
            for bad in (
                "{",
                json.dumps({**saved["result"], "privateCount": 3}),
                json.dumps({**saved["result"], "p50": True}),
            ):
                db.execute("UPDATE demo SET answer=?", (bad,))
                db.execute("UPDATE forecasts SET answer=?", (bad,))
                self.command(*export[:-1], other, fail=True)
        self.assertFalse(other.exists())
