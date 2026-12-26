"""Run the generated custom project in fresh interpreters, without an API."""

import json
import subprocess
import sys
import tempfile
import unittest
import venv
from io import BytesIO
from pathlib import Path
from unittest.mock import Mock, patch
from zipfile import ZipFile

from inventory_api import Stopped

from . import calculation, scaffold
from .bundle_batch import FOLDER, build


class CalculationTest(unittest.TestCase):
    def test_safe_named_totals(self):
        self.assertEqual(json.loads(calculation.validate({"net": -1}, 0)), {"net": -1})
        for value in (
            {}, [], {"n": True}, {"n": 1.2}, {"n": 2**53}, {"n": -(2**53)},
            {"": 1}, {"a" * 33: 1}, {"bad name": 1}, {f"a{i}": i for i in range(25)},
        ):
            with self.subTest(value=value), self.assertRaises(Stopped):
                calculation.validate(value, 0)

    def project(self):
        root = Path(__file__).resolve().parents[1]
        package = Mock()
        package.locate_file.side_effect = lambda name: root / name
        package.read_text.return_value = (root / "LICENSE").read_text()
        package.metadata = {"Requires-Python": ">=3.11"}
        package.requires = ["fastapi", "uvicorn"]
        with patch.object(scaffold, "distribution", return_value=package):
            self.assertNotIn("first_worker/model.py", scaffold.project_files())
            files = scaffold.project_files(calculation=True)
        directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        for name, content in files.items():
            path = directory / name
            path.parent.mkdir(exist_ok=True)
            path.write_bytes(content)
        return directory

    def invoke(self, directory, *args, code=0):
        result = subprocess.run(
            [sys.executable, "-EBS", *args], cwd=directory,
            capture_output=True, text=True, timeout=10,
        )
        self.assertEqual(result.returncode, code, result.stderr)
        return result.stdout.strip()

    def approve(self, directory):
        # Pin the revision just as the loopback server does.
        return self.invoke(directory, "-c", """
from contextlib import closing
from first_worker import CALCULATION, local
from first_worker.__main__ import DATABASE
from forecasts import connect
revision = local.init(DATABASE)
with closing(connect(DATABASE)) as db:
    db.execute("CREATE TABLE demo_session AS SELECT revision FROM stock")
    CALCULATION.approve(db, local.LocalJob(DATABASE), 1, revision)
print(revision)
""")

    def test_run_batch_without_a_server(self):
        project = self.project()
        script = "run_batch.py"
        (project / script).write_bytes(Path(__file__).with_name(script).read_bytes())
        self.invoke(project, script, "status", "0" * 32, code=1)
        self.assertFalse((project / "calculation.sqlite").exists())

        revision = self.invoke(project, script, "prepare")
        self.invoke(project, script, "work", revision, code=1)
        self.invoke(project, script, "approve", revision)  # Discard the reply.
        self.assertEqual(
            json.loads(self.invoke(project, "-m", "first_worker", "receipt")),
            {"revision": revision, "state": "pending"},
        )
        self.invoke(project, script, "work", "0" * 32, code=1)
        expected = {
            "revision": revision, "state": "succeeded",
            "result": {"duplicates": 1, "minutes": 75, "totalCents": 13500},
        }
        self.assertEqual(json.loads(self.invoke(project, script, "work", revision)), expected)
        (project / "first_worker/model.py").write_text('raise RuntimeError("no replay")')
        for action in ("status", "work"):
            self.assertEqual(json.loads(self.invoke(project, script, action, revision)), expected)

    def test_private_batch_with_an_existing_environment(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        with ZipFile(BytesIO(build())) as archive:
            archive.extractall(root)
        project = root / FOLDER
        (project / "first_worker/model.py").write_text(
            "from private_totals import total_minutes\n"
            "INPUT = [30, 45, 75]\n"
            "def calculate(entries): return {'minutes': total_minutes(entries)}\n"
        )
        # Give only the trusted worker a tiny synthetic package. No pip or network.
        env = root / "existing app"
        venv.EnvBuilder(with_pip=False, symlinks=sys.platform != "win32").create(env)
        python = env / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")
        site = subprocess.check_output(
            [python, "-IBc", "import sysconfig; print(sysconfig.get_path('purelib'))"],
            text=True, timeout=10,
        )
        dependency = Path(site.strip()) / "private_totals.py"
        self.assertTrue(dependency.resolve().is_relative_to(env.resolve()))
        dependency.write_text("def total_minutes(entries): return sum(entries)\n")

        script = "run_batch.py"
        revision = self.invoke(project, script, "prepare")
        self.invoke(project, script, "approve", revision)
        self.invoke(project, script, "work", revision, code=1)  # -S hides the package.
        self.assertEqual(
            json.loads(self.invoke(project, script, "status", revision))["state"], "pending"
        )
        subprocess.run(
            [python, "-EBs", script, "work", revision], cwd=project, check=True,
            stdout=subprocess.DEVNULL, timeout=10,
        )
        dependency.unlink()  # The original worker and its reply are gone.
        self.assertEqual(
            json.loads(self.invoke(project, script, "status", revision)),
            {"state": "succeeded", "revision": revision, "result": {"minutes": 150}},
        )

    def test_changed_batch_and_completed_replay(self):
        project = self.project()
        model = project / "first_worker/model.py"
        original = model.read_text()
        revision = self.approve(project)
        cli = ("-m", "first_worker")
        model.write_text(original.replace("12000", "13000"))
        self.invoke(project, *cli, "work", code=1)
        self.assertEqual(
            json.loads(self.invoke(project, *cli, "receipt")),
            {"revision": revision, "state": "pending"},
        )
        model.write_text(original)
        expected = {"duplicates": 1, "minutes": 75, "totalCents": 13500}
        self.assertEqual(json.loads(self.invoke(project, *cli, "work")), expected)
        model.write_text('raise RuntimeError("old results need no import")\n')
        self.assertEqual(json.loads(self.invoke(project, *cli, "work")), expected)

    def test_missing_dependency_keeps_the_original_receipt(self):
        project = self.project()
        (project / "first_worker/model.py").write_text("import absent_batch_package\n")
        revision = self.approve(project)
        result = subprocess.run(
            [sys.executable, "-EBS", "-m", "first_worker", "work"],
            cwd=project, capture_output=True, text=True, timeout=10,
        )
        self.assertEqual(result.returncode, 1)
        self.assertIn(".venv/bin/python -EB", result.stderr)
        self.assertNotIn("absent_batch_package", result.stderr)
        self.assertEqual(
            json.loads(self.invoke(project, "-m", "first_worker", "receipt")),
            {"revision": revision, "state": "pending"},
        )

    def test_worker_is_the_only_importer(self):
        project = self.project()
        (project / "first_worker/model.py").write_text(
            'from pathlib import Path\nPath("loaded").touch()\n'
            'INPUT = ()\ndef calculate(batch): return {"bad": True}\n'
        )
        revision = self.approve(project)
        self.assertFalse((project / "loaded").exists())
        self.invoke(project, "-m", "first_worker", "work", code=1)
        self.assertTrue((project / "loaded").exists())
        self.assertEqual(
            json.loads(self.invoke(project, "-m", "first_worker", "receipt")),
            {"revision": revision, "state": "pending"},
        )
