"""Run from examples/agent-job with python3 -B -m unittest test_bundle."""

import io
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import unittest
import zipfile

import bundle


class TestBundle(unittest.TestCase):
    def test_build_twice_from_a_directory_with_a_queue(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            stale = root / "forecast-worker"
            (stale / "first-job").mkdir(parents=True)
            (stale / "approved-input.json").write_text("unrelated")
            (stale / "first-job/requests.sqlite").write_text("unrelated")
            target = root / "worker.zip"
            args = [sys.executable, "-IB", str(Path(bundle.__file__).resolve()), str(target)]
            subprocess.run(args, cwd=root, stdout=subprocess.DEVNULL, check=True)
            data = target.read_bytes()
            self.assertEqual(bundle.build(), data)
            with zipfile.ZipFile(io.BytesIO(data)) as files:
                self.assertIsNone(files.testzip())
                names = files.namelist()
                self.assertEqual(len(names), 24)
                for name in names:
                    self.assertTrue(name.startswith("agent-forecast/"))
                    self.assertNotIn("..", name.split("/"))
                    self.assertFalse(set(name.split("/")) & {"node_modules", ".git"})
                    self.assertFalse(name.endswith((".sqlite", "approved-id.txt", "approved-input.json")))
                    self.assertTrue(stat.S_ISREG(files.getinfo(name).external_attr >> 16))
                for source, member in bundle.SOURCES.items():
                    self.assertEqual(files.read(bundle.FOLDER + member), (bundle.ROOT / source).read_bytes())
                lock = json.loads(files.read("agent-forecast/package-lock.json"))
                for name, package in lock["packages"].items():
                    if name:
                        self.assertTrue(package["resolved"].startswith("https://registry.npmjs.org/"))
                        self.assertTrue(package["integrity"].startswith("sha512-"))
                        self.assertFalse(package.get("hasInstallScript"))
            target.write_bytes(b"keep")
            with self.assertRaises(subprocess.CalledProcessError):
                subprocess.run(args, cwd=root, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
            self.assertEqual(target.read_bytes(), b"keep")

    def test_refuse_symlinked_source(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            (root / "sample.txt").write_text("unrelated")
            os.symlink("sample.txt", root / "link")
            with self.assertRaises(ValueError):
                bundle.read(root, "link")


if __name__ == "__main__":
    unittest.main()
