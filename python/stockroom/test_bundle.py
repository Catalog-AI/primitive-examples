"""Run with python3 -EBS -m unittest stockroom.test_bundle from python/."""

import hashlib
import io
import json
import os
import stat
import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import mock
from zipfile import ZIP_STORED, ZipFile

from first_worker.bundle_batch import GENERATED, SOURCES

from . import bundle

PYTHON = Path(__file__).resolve().parent.parent
# Written out so that a change to SOURCES needs a review here.
EXPECTED = [
    "LICENSE",
    "README.md",
    "first_worker/BATCH.md",
    "first_worker/__init__.py",
    "first_worker/__main__.py",
    "first_worker/app.py",
    "first_worker/bundle_batch.py",
    "first_worker/calculation.py",
    "first_worker/example_model.py",
    "first_worker/local.py",
    "first_worker/run_batch.py",
    "forecast_routes.py",
    "forecasts.py",
    "inventory_api.py",
    "stockroom/FASTAPI.md",
    "stockroom/__main__.py",
    "stockroom/model.py",
    "stockroom/weeks.csv",
]


class BundleTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(self.enterContext(TemporaryDirectory())).resolve()

    def run_module(self, *args, cwd=PYTHON, fail=False):
        p = subprocess.run([sys.executable, "-EBS", "-m", *args], cwd=cwd, text=True,
                           capture_output=True, timeout=30, env={**os.environ, "TZ": "Asia/Tokyo"})
        if fail:
            self.assertNotEqual(p.returncode, 0)
            self.assertEqual(p.stdout, "")
            self.assertNotIn("Traceback", p.stderr)
        else:
            self.assertEqual(p.returncode, 0, p.stderr)
        return p.stdout.strip()

    def test_separate_processes_build_the_same_bytes(self):
        data = bundle.build()
        for name in ("one.zip", "two.zip"):
            digest = self.run_module("stockroom.bundle", self.tmp / name)
            self.assertEqual(digest, hashlib.sha256(data).hexdigest())
            self.assertEqual((self.tmp / name).read_bytes(), data)

    def test_exact_files_and_metadata(self):
        with ZipFile(io.BytesIO(bundle.build())) as archive:
            self.assertEqual(archive.namelist(), ["stockroom-weekly/" + n for n in EXPECTED])
            for info in archive.infolist():
                self.assertEqual(info.compress_type, ZIP_STORED)
                self.assertEqual(info.date_time, (1980, 1, 1, 0, 0, 0))
                self.assertEqual(info.create_system, 3)
                self.assertEqual(info.external_attr >> 16, stat.S_IFREG | 0o644)
                name = info.filename.removeprefix("stockroom-weekly/")
                source = (PYTHON / ("stockroom-weekly.md" if name == "README.md" else name)).read_bytes()
                self.assertEqual(archive.read(info), source)

    def test_fastapi_folder_from_zip_uses_only_the_selected_counts(self):
        with ZipFile(io.BytesIO(bundle.build())) as archive:
            archive.extractall(self.tmp)
        root, app = self.tmp / "stockroom-weekly", self.tmp / "new app"
        csv = self.tmp / "private shop.csv"
        csv.write_text("week,units\n2026-02-02,0\n2026-02-09,12\n2026-02-16,0\n2026-02-23,34\n")
        args = ("stockroom", csv, "--horizon", "10", "--fastapi", app)
        output = self.run_module(*args, cwd=root)
        self.assertNotIn(csv.name, output)
        self.assertEqual(stat.S_IMODE(app.stat().st_mode), 0o700)
        for name in ("forecast_routes.py", "first_worker/app.py"):
            self.assertEqual((app / name).read_bytes(), (PYTHON / name).read_bytes())
        self.assertEqual((app / "README.md").read_bytes(), (PYTHON / "stockroom/FASTAPI.md").read_bytes())
        self.assertIn("first_worker/model.py", (app / ".gitignore").read_text().splitlines())
        self.assertFalse((app / "run_batch.py").exists())
        self.assertFalse((app / "calculation.sqlite").exists())
        model = (app / "first_worker/model.py").read_bytes()
        source = (PYTHON / "stockroom/model.py").read_bytes() + b"\nINPUT = "
        self.assertTrue(model.startswith(source))
        self.assertEqual(json.loads(model[len(source):]), {
            "history": [0, 12, 0, 34], "horizon": 10, "seed": 7, "trials": 5000,
        })
        self.run_module(*args, cwd=root, fail=True)
        self.assertEqual((app / "first_worker/model.py").read_bytes(), model)

    def test_reject_symlinked_source(self):
        for name in bundle.FILES | {"stockroom-weekly.md"}:
            path = self.tmp / name
            path.parent.mkdir(exist_ok=True)
            path.write_bytes(b"data")
        with mock.patch.object(bundle, "ROOT", self.tmp):
            bundle.build()
            source = self.tmp / "stockroom/weeks.csv"
            source.unlink()
            source.symlink_to(self.tmp / "LICENSE")
            with self.assertRaises(OSError):
                bundle.build()

    def test_never_overwrite(self):
        existing, missing = self.tmp / "existing.zip", self.tmp / "missing.zip"
        existing.write_bytes(b"keep")
        link, dangling = self.tmp / "link.zip", self.tmp / "dangling.zip"
        link.symlink_to(existing)
        dangling.symlink_to(missing)
        for output in (existing, link, dangling):
            self.run_module("stockroom.bundle", output, fail=True)
        self.assertEqual(existing.read_bytes(), b"keep")
        self.assertTrue(link.is_symlink() and dangling.is_symlink())
        self.assertFalse(missing.exists())

    def test_receipt_in_download_folder_fails_without_creating_a_database(self):
        with ZipFile(io.BytesIO(bundle.build())) as archive:
            archive.extractall(self.tmp)
        root = self.tmp / "stockroom-weekly"
        self.run_module("first_worker", "receipt", cwd=root, fail=True)
        self.assertFalse(list(root.rglob("*.sqlite*")))

    def test_extracted_sample_and_staging_only(self):
        with ZipFile(io.BytesIO(bundle.build())) as archive:
            archive.extractall(self.tmp)
        root, batch = self.tmp / "stockroom-weekly", self.tmp / "batch"
        sample = ("stockroom", "stockroom/weeks.csv")
        for flags, p90 in (((), 199), (("--horizon", "10"), 484)):
            self.assertEqual(json.loads(self.run_module(*sample, *flags, cwd=root))["p90"], p90)
        self.run_module(*sample, "--batch", batch, cwd=root)
        self.assertEqual(stat.S_IMODE(batch.stat().st_mode), 0o700)
        # An exact match also proves that staging created no database.
        staged = {p.relative_to(batch).as_posix() for p in batch.rglob("*") if p.is_file()}
        self.assertEqual(staged, {*SOURCES, *GENERATED, "BATCH.md"})
        self.assertIn(b"\nINPUT = {", (batch / "first_worker/model.py").read_bytes())
        self.run_module(*sample, "--batch", batch, cwd=root, fail=True)


if __name__ == "__main__":
    unittest.main()
