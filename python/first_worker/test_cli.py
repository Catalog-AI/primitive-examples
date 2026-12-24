"""Drive the terminal worker in a new process with just the standard library."""

import json
import os
import py_compile
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from http.server import BaseHTTPRequestHandler
from io import StringIO
from pathlib import Path
from socketserver import TCPServer
from threading import Thread
from unittest.mock import Mock, patch

from forecasts import connect, record_stock, start
from inventory_api import Stopped

from . import __main__ as cli
from . import local

EXPECTED = {"trials": 100000, "stockouts": 49415, "totalShortfall": 1319085}


class CalculateTest(unittest.TestCase):
    def test_each_count_starts_from_the_same_seed(self):
        # Thirty days of at most 20 units can never exceed 600.
        self.assertEqual(
            local.calculate(600),
            {"trials": 100000, "stockouts": 0, "totalShortfall": 0},
        )
        self.assertEqual(local.calculate(300), EXPECTED)


class LocalCallerTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "first-worker.sqlite"
        self.revision = local.init(self.path)
        self.db = connect(self.path)
        self.addCleanup(self.db.close)

    def test_correct_a_bad_calculation_without_another_approval(self):
        args = self.path, self.revision
        self.assertEqual(local.status(*args), {"state": "ready", "stock": 300})
        self.assertIsNone(local.work(*args))
        self.assertEqual(local.approve(*args)["state"], "pending")
        self.assertEqual(local.approve(*args)["state"], "pending")
        bad = {**EXPECTED, "totalShortfall": 0}
        with (
            patch.object(local, "calculate", return_value=bad),
            self.assertRaises(Stopped),
        ):
            local.work(*args)
        self.assertEqual(local.status(*args)["state"], "pending")

        with patch.object(local, "calculate", return_value=EXPECTED) as calculate:
            local.work(*args)
            self.assertEqual(local.status(*args)["result"], EXPECTED)
            self.assertIsNone(local.work(*args))
            calculate.assert_called_once_with(300)
        self.assertEqual(self.db.execute("SELECT count(*) FROM demo").fetchone()[0], 1)

    def test_change_before_approval_leaves_the_revision_ready(self):
        args = self.path, self.revision
        with (
            patch.object(local, "_source_digest", return_value=b"edited"),
            self.assertRaises(local.CalculationChanged),
        ):
            local.approve(*args)
        self.assertEqual(local.status(*args)["state"], "ready")

    def test_no_pickup_with_a_different_stock_count(self):
        local.approve(self.path, self.revision)
        self.db.execute("UPDATE demo SET stock=301")
        with patch.object(local, "calculate") as calculate:
            self.assertIsNone(local.work(self.path, self.revision))
            calculate.assert_not_called()

    def test_no_automatic_retry_or_read_after_transfer(self):
        with self.assertRaises(Stopped):
            start(self.db, local.LocalJob(self.path, lose_reply=True), 1, self.revision)
        args = self.path, self.revision
        self.assertEqual(local.approve(*args)["state"], "unconfirmed")
        self.assertIsNone(local.work(*args))
        record_stock(self.db, 2, 1, 300, local.TARGET)
        with self.assertRaises(Stopped):
            local.status(*args)
        with self.assertRaises(Stopped):
            local.approve(*args)


class ScaffoldTest(unittest.TestCase):
    def test_pdf_is_opt_in_and_keeps_the_same_app_dependencies(self):
        from . import scaffold

        root = Path(__file__).resolve().parents[1]
        package = Mock()
        package.locate_file.side_effect = lambda name: root / name
        package.read_text.return_value = (root / "LICENSE").read_text()
        package.metadata = {"Requires-Python": ">=3.11"}
        package.requires = ["fastapi", "uvicorn"]
        with patch.object(scaffold, "distribution", return_value=package):
            plain = scaffold.project_files()
            report = scaffold.project_files(with_pdf=True)

        self.assertEqual(len(plain), 11)
        script = root / "forecast_pdf" / "forecast_pdf.py"
        self.assertEqual(report.pop("forecast_pdf.py"), script.read_bytes())
        self.assertEqual(
            report.pop(".gitignore"), plain.pop(".gitignore") + b"stock-risk.pdf\n"
        )
        self.assertEqual(plain, report)


class AppQueueTest(unittest.TestCase):
    def test_setup_mistakes_leave_the_original_queue_intact(self):
        from .app_jobs.jobs import Jobs

        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        source = Path(__file__).with_name("app_jobs")
        package = root / "report_jobs"
        package.mkdir()
        for name in ("__init__.py", "__main__.py", "jobs.py", "calculation.py"):
            (package / name).write_bytes((source / name).read_bytes())

        def reject(action, path, message):
            result = subprocess.run(
                [sys.executable, "-EBS", "-m", "report_jobs", action, str(path)],
                cwd=root,
                capture_output=True,
                text=True,
                timeout=15,
            )
            self.assertEqual(result.returncode, 1)
            self.assertEqual(result.stdout, "")
            self.assertIn(message, result.stderr)
            self.assertNotIn("Traceback", result.stderr)
            self.assertNotIn(str(root), result.stderr)

        path = root / "private jobs.sqlite"
        reject("work", path.name, "absolute path")
        reject("work", path, "Do not run init")
        reject("init", path.parent / "missing" / path.name, "parent directory")
        self.assertFalse(path.exists())

        jobs = Jobs(path)
        jobs.init()
        pending = jobs.submit(1, "march", {"invoices": [50, 75], "payment": 125})
        saved = path.read_bytes()
        reject("init", path, "Nothing changed")
        unrelated = root / "unrelated.sqlite"
        unrelated.write_bytes(b"unrelated data")
        reject("work", unrelated, "Check the original queue")
        self.assertEqual(unrelated.read_bytes(), b"unrelated data")
        self.assertEqual(path.read_bytes(), saved)
        self.assertEqual(jobs.read(1, "march"), pending)
        self.assertTrue(jobs.work_one())
        self.assertEqual(jobs.read(1, "march")["result"], {"minimumInvoices": 2})


class WorkCommandTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "first-worker.sqlite"
        local.init(self.path)
        self.db = connect(self.path)
        self.addCleanup(self.db.close)
        # The server pins the first revision and keeps it across restarts.
        self.db.execute("CREATE TABLE demo_session AS SELECT revision FROM stock")
        self.revision = self.db.execute("SELECT revision FROM demo_session").fetchone()[
            0
        ]
        self.api = local.LocalJob(self.path)

    def command(self, *args):
        return {
            "args": [sys.executable, "-BS", "-m", "first_worker", *args],
            "cwd": self.path.parent,
            "env": {
                **os.environ,
                "PYTHONPATH": str(Path(__file__).resolve().parents[1]),
            },
            "text": True,
        }

    def work(self, *args, **options):
        return self.invoke("work", *args, **options)

    def invoke(self, *args, error=None, code=1):
        process = subprocess.run(
            **self.command(*args), capture_output=True, timeout=15, check=False
        )
        if error:
            self.assertEqual(process.returncode, code)
            self.assertEqual(process.stdout, "")
            self.assertIn(error, process.stderr)
            self.assertNotIn("Traceback", process.stderr)
            return
        self.assertEqual(process.returncode, 0, process.stderr)
        return json.loads(process.stdout)

    def test_wait_for_one_explicit_approval(self):
        other = record_stock(self.db, 2, 2, 50, local.TARGET)
        start(self.db, self.api, 2, other)
        with subprocess.Popen(
            **self.command("work", "--wait-for-approval", "5"),
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        ) as worker:
            self.assertIn("Waiting for local approval", worker.stderr.readline())
            self.assertEqual(local.status(self.path, self.revision)["state"], "ready")
            self.assertEqual(
                local.approve(self.path, self.revision)["state"], "pending"
            )
            out, err = worker.communicate(timeout=15)
        self.assertEqual((worker.returncode, err), (0, ""))
        self.assertEqual(json.loads(out), EXPECTED)
        self.assertEqual(self.work("--wait-for-approval", "1"), EXPECTED)
        waiting = self.db.execute("SELECT stock FROM demo WHERE answer IS NULL")
        self.assertEqual([row["stock"] for row in waiting], [50])

    def test_wait_expires_without_a_request(self):
        self.work("--wait-for-approval", "1", error="wait expired", code=3)
        self.assertEqual(local.status(self.path, self.revision)["state"], "ready")
        self.assertEqual(self.db.execute("SELECT count(*) FROM demo").fetchone()[0], 0)
        for seconds in ("0", "3601"):
            self.work("--wait-for-approval", seconds, error="1 to 3600", code=2)

    def test_watch_an_approval_between_intent_and_receipt(self):
        # The local submitter records intent before it has a receipt.
        states = [{"state": state} for state in ("ready", "unconfirmed", "pending")]
        with (
            patch.object(cli, "current", side_effect=states),
            patch.object(cli, "time") as clock,
            redirect_stderr(StringIO()),
        ):
            clock.monotonic.return_value = 0
            cli._wait_for_approval(self.db, self.revision, 5)
            self.assertEqual(clock.sleep.call_count, 2)
        self.assertEqual(local.status(self.path, self.revision)["state"], "ready")

    def test_late_approval_stays_pending(self):
        with (
            patch.object(cli, "DATABASE", self.path),
            patch.object(cli, "time") as clock,
            redirect_stderr(StringIO()),
        ):
            clock.monotonic.return_value = 0

            def late_approval(seconds):
                clock.monotonic.return_value = 1
                local.approve(self.path, self.revision)

            clock.sleep.side_effect = late_approval
            with self.assertRaises(SystemExit) as expired:
                cli.work_approved(wait_for_approval=1)
        self.assertEqual(expired.exception.code, 3)
        self.assertEqual(local.status(self.path, self.revision)["state"], "pending")

    def test_work_and_replay_skip_an_older_forecast(self):
        other = record_stock(self.db, 2, 2, 50, local.TARGET)
        start(self.db, self.api, 2, other)
        self.work(error="ready")
        start(self.db, self.api, 1, self.revision)
        self.assertEqual(self.work(), EXPECTED)
        self.assertEqual(self.work(), EXPECTED)
        waiting = self.db.execute("SELECT stock FROM demo WHERE answer IS NULL")
        self.assertEqual([row["stock"] for row in waiting], [50])

    def test_work_recovers_the_background_result_before_the_first_get(self):
        start(self.db, self.api, 1, self.revision)
        # A distinct valid result shows that the new process reads the saved answer.
        result = {"trials": 100000, "stockouts": 1, "totalShortfall": 2}
        with patch.object(local, "calculate", return_value=result) as calculate:
            self.assertEqual(local.work(self.path, self.revision), result)
        calculate.assert_called_once_with(300)
        self.assertEqual(self.work(), result)

    def copy_and_approve(self):
        package = self.path.parent / "first_worker"
        package.mkdir()
        for name in ("__init__.py", "__main__.py", "local.py"):
            (package / name).write_bytes(
                Path(local.__file__).with_name(name).read_bytes()
            )
        local.approve(self.path, self.revision)
        return package / "local.py"

    def test_only_the_original_calculation_can_finish_a_pending_job(self):
        entry = self.copy_and_approve()
        original = entry.read_bytes()
        entry.write_bytes(original.replace(b"seed * 21", b"seed * 20"))
        self.work(error="Calculation changed")
        entry.write_bytes(original)
        model = entry.with_name("model.py")
        model.write_text("raise AssertionError('imported report')\n")
        self.work(error="Calculation changed")
        self.assertEqual(local.status(self.path, self.revision)["state"], "pending")

        model.unlink()
        self.assertEqual(self.work(), EXPECTED)
        entry.write_bytes(original + b"# Edited after pickup\n")
        self.assertEqual(self.work(), EXPECTED)

    def test_same_size_edit_with_stale_bytecode_cannot_finish_a_pending_job(self):
        entry = self.copy_and_approve()
        original = entry.read_bytes()
        entry.write_bytes(original.replace(b"seed * 21", b"seed * 20"))
        os.utime(entry, (100, 100))
        py_compile.compile(
            str(entry),
            doraise=True,
            invalidation_mode=py_compile.PycInvalidationMode.TIMESTAMP,
        )
        entry.write_bytes(original)
        os.utime(entry, (100, 100))
        self.work(error="Stale Python cache")
        self.assertEqual(local.status(self.path, self.revision)["state"], "pending")
        os.utime(entry, (102, 102))
        self.assertEqual(self.work(), EXPECTED)

    def test_unversioned_pending_job_stays_pending(self):
        local.approve(self.path, self.revision)
        self.db.execute("DROP TABLE demo_source")
        self.work(error="No saved calculation version")
        self.assertEqual(local.status(self.path, self.revision)["state"], "pending")
        self.assertIsNone(self.db.execute("SELECT answer FROM demo").fetchone()[0])

    def test_work_never_confirms_a_lost_reply(self):
        with self.assertRaises(Stopped):
            start(self.db, local.LocalJob(self.path, lose_reply=True), 1, self.revision)
        self.work(error="unconfirmed")
        self.work("--wait-for-approval", "5", error="unconfirmed")
        self.assertIsNone(self.db.execute("SELECT answer FROM demo").fetchone()[0])
        self.assertIsNone(self.db.execute("SELECT run FROM forecasts").fetchone()[0])

    def test_local_receipt_without_a_server(self):
        self.db.execute("DROP TABLE demo_session")
        ready = {"revision": self.revision, "state": "ready"}
        self.assertEqual(self.invoke("receipt"), ready)
        with self.assertRaises(Stopped):
            start(self.db, local.LocalJob(self.path, lose_reply=True), 1, self.revision)
        self.assertEqual(self.invoke("receipt"), {**ready, "state": "unconfirmed"})
        self.assertIsNone(self.db.execute("SELECT run FROM forecasts").fetchone()[0])

        recover = ("receipt", "--recover", self.revision)
        for _ in range(2):
            self.assertEqual(self.invoke(*recover), {**ready, "state": "pending"})
        jobs = self.db.execute("SELECT count(*), count(answer) FROM demo").fetchone()
        self.assertEqual(tuple(jobs), (1, 0))
        self.assertEqual(local.work(self.path, self.revision), EXPECTED)

    def test_receipt_does_not_approve_or_create_a_job(self):
        recover = ("receipt", "--recover", self.revision)
        self.invoke(*recover, error="saved local approval")
        self.db.execute("UPDATE forecasts SET sent=1")
        self.invoke(*recover, error="saved local approval")
        self.assertEqual(self.db.execute("SELECT count(*) FROM demo").fetchone()[0], 0)
        self.assertIsNone(self.db.execute("SELECT run FROM forecasts").fetchone()[0])

    def test_receipt_rejects_a_different_revision_session_or_input(self):
        with self.assertRaises(Stopped):
            start(self.db, local.LocalJob(self.path, lose_reply=True), 1, self.revision)
        recover = ("receipt", "--recover")
        self.invoke(*recover, "another", error="saved local approval")
        self.db.execute("UPDATE demo_session SET revision='another'")
        self.invoke(*recover, self.revision, error="saved local approval")
        self.db.execute("UPDATE demo_session SET revision=?", (self.revision,))
        self.db.execute("UPDATE demo SET stock=301")
        self.invoke(*recover, self.revision, error="saved local approval")
        self.assertIsNone(self.db.execute("SELECT run FROM forecasts").fetchone()[0])

    def test_work_after_a_transfer_leaves_the_old_request_alone(self):
        start(self.db, self.api, 1, self.revision)
        record_stock(self.db, 2, 1, 300, local.TARGET)
        self.work(error="current forecast")
        self.work("--wait-for-approval", "5", error="current forecast")
        self.assertIsNone(self.db.execute("SELECT answer FROM demo").fetchone()[0])


def reply(state, *, status=200, headers=None, **fields):
    body = json.dumps({"state": state, "stock": 300, **fields})
    return status, headers or {}, body


class WaitTest(unittest.TestCase):
    """Script loopback replies and advance a fake clock instead of sleeping."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "first-worker.sqlite"
        local.init(self.path)
        self.now = 0
        self.sleeps = []
        self.replies = replies = []
        self.seen = seen = []

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                seen.append((self.command, self.path, dict(self.headers)))
                status, headers, body = replies.pop(0)
                self.send_response(status)
                for name, value in headers.items():
                    self.send_header(name, value)
                self.end_headers()
                self.wfile.write(body.encode())

            do_POST = do_GET

            def log_message(self, *args):
                pass

        server = TCPServer((cli.HOST, 0), Handler)
        self.addCleanup(server.server_close)
        thread = Thread(target=server.serve_forever, args=(0.01,))
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)

        self.db = connect(self.path)
        self.addCleanup(self.db.close)
        self.db.execute(
            "CREATE TABLE demo_session AS SELECT revision, NULL AS port, "
            "'read-secret' AS reader, 'approve-secret' AS approver FROM stock"
        )
        self.db.execute("UPDATE demo_session SET port=?", (server.server_address[1],))
        revision = self.db.execute("SELECT revision FROM demo_session").fetchone()[0]
        self.url = "/forecasts/" + revision

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.now += seconds

    def run_cli(self, *args):
        clock = Mock()
        clock.monotonic.side_effect = lambda: self.now
        clock.sleep.side_effect = self.sleep
        out, err, code = StringIO(), StringIO(), 0
        with (
            patch.object(cli, "DATABASE", self.path),
            patch.object(cli, "time", clock),
            patch.object(sys, "argv", ["first_worker", *args]),
            redirect_stdout(out),
            redirect_stderr(err),
        ):
            try:
                cli.main()
            except SystemExit as stop:
                code = stop.code
        if isinstance(code, str):  # The interpreter prints this and exits 1.
            err.write(code)
            code = 1
        self.assertNotIn("secret", out.getvalue() + err.getvalue())
        return code, out.getvalue(), err.getvalue()

    def assert_only_reads(self, count):
        self.assertEqual([seen[:2] for seen in self.seen], [("GET", self.url)] * count)
        for _, _, headers in self.seen:
            self.assertEqual(headers["Authorization"], "Bearer read-secret")
            self.assertNotIn("X-Approve", headers)

    def test_wait_follows_each_server_delay_until_success(self):
        self.replies += [
            reply("pending", headers={"Retry-After": "5"}),
            reply("pending", headers={"Retry-After": "7"}),
            reply("succeeded", result=EXPECTED),
        ]
        code, out, _ = self.run_cli("status", "--wait")
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(out), EXPECTED)
        self.assertEqual(self.sleeps, [5, 7])
        self.assert_only_reads(3)

    def test_wait_stops_without_sleeping_past_the_deadline(self):
        self.replies.append(reply("pending", headers={"Retry-After": "5"}))
        code, out, err = self.run_cli("status", "--wait", "5")
        self.assertEqual((code, out), (3, ""))
        self.assertIn("No final state", err)
        self.assertEqual(self.sleeps, [])
        self.assert_only_reads(1)

    def test_wait_never_submits_a_ready_forecast(self):
        self.replies.append(reply("ready"))
        code, out, err = self.run_cli("status", "--wait")
        self.assertEqual((code, out), (1, ""))
        self.assertIn("ready", err)
        self.assert_only_reads(1)
        self.assertEqual(self.sleeps, [])
        for action in ("approve-local", "work", "serve"):
            with self.subTest(action=action):
                self.assertEqual(self.run_cli(action, "--wait")[0], 2)
        for action in ("approve-local", "status", "serve"):
            with self.subTest(action=action):
                self.assertEqual(self.run_cli(action, "--wait-for-approval", "5")[0], 2)
        self.assert_only_reads(1)

    def test_wait_stops_on_the_first_unusable_reply(self):
        again = {"Retry-After": "5"}
        invalid = {**EXPECTED, "trials": 1}
        cases = {
            "unconfirmed": reply("unconfirmed"),
            "failed": reply("failed"),
            "unknown": reply("secret", headers=again),
            "no delay": reply("pending"),
            "negative": reply("pending", headers={"Retry-After": "-1"}),
            "fractional": reply("pending", headers={"Retry-After": "1.5"}),
            "other stock": reply("succeeded", stock=301, result=EXPECTED),
            "overlong": (
                200,
                again,
                reply("succeeded", result=EXPECTED)[2] + " " * 4096,
            ),
            "invalid result": reply("succeeded", result=invalid),
            "missing result": reply("succeeded"),
            "not JSON": (200, again, "secret"),
            "not an object": (200, again, '["secret"]'),
            "HTTP 202": reply("pending", status=202, headers=again),
            "redirect": reply("secret", status=302, headers={"Location": "/secret"}),
            "conflict": reply("secret", status=409, headers=again),
            "unavailable": reply("secret", status=503, headers=again),
        }
        for name, scripted in cases.items():
            with self.subTest(name):
                self.seen.clear()
                self.replies[:] = [scripted]
                code, out, _ = self.run_cli("status", "--wait")
                self.assertEqual((code, out), (1, ""))
                self.assertEqual(self.sleeps, [])
                self.assert_only_reads(1)

    def test_status_without_wait_still_prints_one_reply(self):
        self.replies.append(reply("pending", headers={"Retry-After": "5"}))
        body = self.replies[0][2]
        code, out, err = self.run_cli("status")
        self.assertEqual((code, err), (0, ""))
        self.assertEqual(out, f"GET {self.url} -> 200\nRetry-After: 5\n{body}\n")
        self.assertEqual(self.sleeps, [])
        self.assert_only_reads(1)
