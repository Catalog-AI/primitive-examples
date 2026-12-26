"""Offline unittest checks for free_export.py against a fake hosted service. No network."""

import contextlib
import hashlib
import importlib
import io
import json
import os
import ssl
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import free_export as fe

TRIAL, RUN, FILE = "tr_" + "1" * 32, "run_" + "2" * 32, "art_" + "3" * 32
SECRET, VERSION = "guest_" + "4" * 32, "ver_" + "5" * 32
RECEIPT = {"id": RUN, "job": "worker-crash", "versionId": VERSION, "createdAt": "2026-12-01T00:00:00Z"}
JOB, DOWNLOAD = "/v1/jobs/worker-crash/runs", f"/v1/artifacts/{FILE}/download"
TRIAL_PATH, RUN_PATH = f"/v1/trials/{TRIAL}", f"/v1/runs/{RUN}"
CSV = ("id,total\n" + "".join(f"{i},{i * 10}\n" for i in range(1, 201))).encode()
DIGEST = "276d2b32265d750026b009ccb6ae35e79b2d5d275381799a22b6e488c1182179"  # From the JS fixture
SWAPS = {"total": (b"200,2000", b"200,2001"), "identifiers": (b"200,2000", b"201,2000"),
         "order": (b"1,10\n2,20", b"2,20\n1,10")}
CLEANUP = [f"DELETE {TRIAL_PATH}", f"GET {TRIAL_PATH}"]
STARTED = "Starting the hosted sample. This can take a few minutes."
REPLAYED = "Replay returned the same run. Waiting for it to finish."
VERIFYING, DELETING = "Verifying the run evidence and file.", "Requesting trial deletion."


class Terminal(io.StringIO):
    def isatty(self):
        return True


class BrokenTerminal(Terminal):
    def write(self, text):
        raise OSError(SECRET)


def reply(value, status=200):
    return status, json.dumps(value).encode()


class FakeService:
    """An in-memory hosted API that checks every request and can inject named faults."""

    def __init__(self, test, *faults):
        self.t, self.faults, self.csv = test, set(faults), CSV
        self.calls, self.events, self.waits = [], [], []
        self.deleted, self.polls, self.last = False, 0, None
        self.active_polls = 1
        for fault, (old, new) in SWAPS.items():
            if fault in self.faults:
                self.csv = CSV.replace(old, new)

    def send(self, method, path, headers, body, cap):
        t, f, auth = self.t, self.faults, headers.get("Authorization")
        self.calls.append((method, path, dict(headers), body, cap))
        self.events.append(f"{method} {path}")
        t.assertTrue(path.startswith("/v1/") and "?" not in path and "#" not in path)
        others = {k: v for k, v in headers.items() if k != "Authorization"}
        t.assertNotIn(SECRET, path + repr(body) + repr(others))
        if path == "/v1/trials":
            t.assertEqual((method, headers, body), ("POST", {"Content-Type": "application/json"}, b"{}"))
            if "admission" in f:
                return reply({"error": SECRET}, 429)
            token = "bad\r\n" + SECRET if "bad-token" in f else SECRET
            return reply({"id": TRIAL, "remaining": 1, "token": token,
                          "chargeMicroUsd": int("price" in f),
                          "backend": SECRET if "echo" in f else "fixture"}, 201)
        if path == DOWNLOAD and auth is None:
            t.assertEqual((method, headers, body), ("GET", {}, None))
            return (200 if "public" in f else 401), (CSV if "leak" in f else b"")
        t.assertEqual(auth, "Bearer " + SECRET)
        if path == TRIAL_PATH:
            t.assertEqual((set(headers), body), ({"Authorization"}, None))
            if method == "DELETE":
                t.assertFalse(self.deleted)
                if "cleanup-limit" in f:
                    return reply({}, 429)
                if "cleanup-error" in f:
                    raise ConnectionResetError(SECRET)
                if "wrong-delete" in f:
                    return reply({"id": RUN, "status": "deleting"})
                self.deleted = True
                return reply({"id": TRIAL, "status": "deleting"})
            t.assertTrue(self.deleted and method == "GET")
            return reply({}, 200 if "revocation" in f else 401)
        t.assertFalse(self.deleted)
        if path == JOB:
            t.assertEqual((method, set(headers)), ("POST", {"Authorization", "Content-Type", "Idempotency-Key"}))
            if "reserve" in f:
                return reply({"error": SECRET}, 429)
            t.assertEqual(json.loads(body), {"input": {"rows": 200}})
            t.assertRegex(headers["Idempotency-Key"], r"\A[0-9a-f-]{36}\Z")
            if self.last:
                t.assertEqual((body, headers), self.last)
            run = RUN + "\n" if "bad-id" in f else RUN
            if self.last and "replay" in f:
                run = "run_" + "9" * 32
            version = "ver_" + "9" * 32 if self.last and "version" in f else VERSION
            self.last = (body, dict(headers))
            return reply({**RECEIPT, "id": run, "versionId": version, "status": "queued",
                          "statusUrl": "https://other.invalid/never-follow"}, 202)
        t.assertEqual((method, set(headers), body), ("GET", {"Authorization"}, None))
        if path == RUN_PATH:
            self.polls += 1
            if self.polls <= self.active_polls or "stuck" in f:
                return reply({**RECEIPT, "status": "retry_wait"})
            if "redirect" in f:
                return 302, b""
            return reply({**RECEIPT, "status": "failed" if "terminal" in f else "succeeded",
                          "output": {"artifactId": RUN if "mismatch" in f else FILE},
                          "costMicroUsd": False if "bool-cost" in f else 0, "queueMs": 12, "executionMs": 340,
                          "artifacts": [{"id": FILE, "name": "report.csv", "size": len(self.csv),
                                         "contentType": "text/csv",
                                         "digest": hashlib.sha256(self.csv).hexdigest()}]})
        if path == RUN_PATH + "/evidence":
            if "drop" in f:
                raise TimeoutError(SECRET)
            if "oversize" in f:
                return 200, b" " * (fe.JSON_CAP + 1)
            return reply({"runId": RUN, "status": "succeeded", "costMicroUsd": 0,
                          "attemptCount": 3 if "extra" in f else 2,
                          "attempts": [{"exitCode": 42}, {"exitCode": 0}],
                          "verification": {"verdict": "one_confirmed", "observedCount": 1, "missing": [],
                                           "effect": "other" if "effect" in f else "fixture.export_committed",
                                           "coverage": "partial" if "missing" in f else "complete"}})
        t.assertEqual(path, DOWNLOAD)
        if "download-limit" in f:
            return reply({}, 429)
        if "file-redirect" in f:
            return 307, b""
        if "corrupt" in f:
            return 200, self.csv.replace(b"100", b"101", 1)
        return 200, self.csv + (b"9" if "long" in f else b"")


class FreeExportTest(unittest.TestCase):
    def fail_with(self, *faults):
        service = FakeService(self, *faults)
        with self.assertRaises(fe.TrialError) as caught:
            fe.run_free_sample(service.send, service.waits.append)
        message = fe.failure_message(caught.exception)
        for secret in (TRIAL, RUN, FILE, SECRET, "--run-free-sample"):
            self.assertNotIn(secret, message)
        self.assertEqual(service.events.count("POST /v1/trials"), 1)
        self.assertLessEqual(service.events.count(f"POST {JOB}"), 2)
        return service, message

    def test_one_logical_run_with_verified_write_and_cleanup(self):
        service = FakeService(self)
        result = fe.run_free_sample(service.send, service.waits.append)
        self.assertEqual((fe.EXPECTED_CSV, len(CSV), hashlib.sha256(CSV).hexdigest()), (CSV, 1593, DIGEST))
        self.assertIsInstance(result.pop("elapsedMs"), int)
        self.assertEqual(result, {
            "backend": "fixture", "rows": 200, "attempts": [42, 0], "replayMatched": True, "writes": 1,
            "bytes": 1593, "sha256": DIGEST, "anonymousStatus": 401, "costMicroUsd": 0, "queueMs": 12,
            "executionMs": 340, "deletionRequested": True, "tokenRevoked": True})
        self.assertEqual(service.events, [
            "POST /v1/trials", f"POST {JOB}", f"POST {JOB}", f"GET {RUN_PATH}", f"GET {RUN_PATH}",
            f"GET {RUN_PATH}/evidence", f"GET {DOWNLOAD}", f"GET {DOWNLOAD}", *CLEANUP])
        self.assertEqual(service.waits, [5])
        keys = {headers.get("Idempotency-Key") for _, path, headers, _, _ in service.calls if path == JOB}
        self.assertEqual(len(keys), 1)
        authorized = {path for _, path, headers, _, _ in service.calls if "Authorization" in headers}
        self.assertEqual(authorized, {JOB, RUN_PATH, RUN_PATH + "/evidence", DOWNLOAD, TRIAL_PATH})
        self.assertEqual((service.calls[6][2], service.calls[7][4]), ({}, 1593))
        for secret in (TRIAL, RUN, FILE, SECRET):
            self.assertNotIn(secret, json.dumps(result))

    def test_429_stops_and_points_to_offline_checks(self):
        for fault, cleanup in (("admission", "did not accept a trial token"), ("reserve", "revocation confirmed")):
            with self.subTest(fault):
                service, message = self.fail_with(fault)
                for text in ("HTTP 429", cleanup, "test_free_export.py", "Stop submitting jobs"):
                    self.assertIn(text, message)
                tail = [f"POST {JOB}", *CLEANUP] if fault == "reserve" else []
                self.assertEqual(service.events, ["POST /v1/trials", *tail])

    def test_rejections_still_delete_and_check_revocation(self):
        for fault in ("price", "public", "leak", "replay", "version", "bad-id", "bool-cost", "missing",
                      "mismatch", "effect", "extra", "corrupt", "total", "file-redirect",
                      "identifiers", "order", "long", "oversize", "redirect", "drop", "terminal", "stuck"):
            with self.subTest(fault):
                service, message = self.fail_with(fault)
                self.assertEqual(service.events[-2:], CLEANUP)
                self.assertIn("revocation confirmed", message)
                if fault == "price":
                    self.assertEqual(len(service.events), 3)
                if fault == "stuck":
                    self.assertEqual((service.polls, len(service.waits)), (fe.POLLS, fe.POLLS - 1))

    def test_capacity_during_download_and_cleanup(self):
        service, message = self.fail_with("download-limit")
        self.assertEqual(service.events[-2:], CLEANUP)
        self.assertIn("HTTP 429", message)
        self.assertIn("revocation confirmed", message)
        for faults in (("terminal", "cleanup-limit"), ("wrong-delete",)):
            service, message = self.fail_with(*faults)
            self.assertEqual(service.events[-1], CLEANUP[0])
            self.assertIn("Cleanup remains unconfirmed", message)
            self.assertEqual("HTTP 429" in message, "cleanup-limit" in faults)

    def test_untrusted_backend_is_not_printed(self):
        service = FakeService(self, "echo")
        result = fe.run_free_sample(service.send, service.waits.append)
        self.assertNotIn("backend", result)
        self.assertNotIn(SECRET, json.dumps(result))

    def test_unconfirmed_cleanup_is_reported_honestly(self):
        for faults in (("cleanup-limit",), ("cleanup-error",), ("revocation",), ("terminal", "cleanup-error")):
            with self.subTest(faults):
                service, message = self.fail_with(*faults)
                self.assertIn("Cleanup remains unconfirmed", message)
                self.assertNotIn("revocation confirmed", message)
                self.assertEqual(service.events[-1], CLEANUP[1] if "revocation" in faults else CLEANUP[0])
                self.assertEqual("HTTP 429" in message, "cleanup-limit" in faults)
                self.assertEqual("Run ended without success" in message, "terminal" in faults)

    def test_unusable_token_is_never_sent(self):
        service, message = self.fail_with("bad-token")
        self.assertEqual(service.events, ["POST /v1/trials"])
        self.assertIn("did not accept a trial token", message)

    def test_raw_exceptions_are_not_trusted(self):
        message = fe.failure_message(RuntimeError("HTTP 429. " + SECRET))
        self.assertNotIn("429", message)
        self.assertNotIn(SECRET, message)

    def test_import_and_default_invocation_stay_offline(self):
        with mock.patch("http.client.HTTPSConnection") as connection, \
                mock.patch("socket.create_connection") as dial:
            importlib.reload(fe)
            for argv in ([], ["--run-free-sample", "x"], ["--run-free-sample=1"], ["run-free-sample"]):
                out = io.StringIO()
                with contextlib.redirect_stdout(out):
                    self.assertEqual(fe.main(argv), 2 if argv else 0)
                self.assertIn("Offline by default", out.getvalue())
        connection.assert_not_called()
        dial.assert_not_called()

    def test_cli_prints_results_and_failures_without_secrets(self):
        for faults, code in (((), 0), (("reserve",), 1)):
            service, out, err = FakeService(self, *faults), io.StringIO(), io.StringIO()
            with mock.patch.object(fe, "https_send", service.send), mock.patch.object(fe.time, "sleep"), \
                    contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                self.assertEqual(fe.main(["--run-free-sample"]), code)
            if code == 0:
                self.assertTrue(json.loads(out.getvalue())["tokenRevoked"])
            else:
                self.assertIn("HTTP 429", err.getvalue())
            for secret in (TRIAL, RUN, FILE, SECRET):
                self.assertNotIn(secret, out.getvalue() + err.getvalue())

    def run_cli(self, err, *faults):
        service, out = FakeService(self, *faults), io.StringIO()
        with mock.patch.object(fe, "https_send", service.send), \
                mock.patch.object(fe.time, "sleep", service.waits.append), \
                contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = fe.main(["--run-free-sample"])
        return service, code, out.getvalue()

    def test_progress_order_during_delayed_success(self):
        service = FakeService(self)
        service.active_polls = 20
        fe.run_free_sample(service.send, service.waits.append, show=service.events.append)
        polls = [f"GET {RUN_PATH}"] * 10
        self.assertEqual(service.events, [
            STARTED, "POST /v1/trials", f"POST {JOB}", f"POST {JOB}", REPLAYED,
            *polls, "Still active after 10 checks.", *polls, "Still active after 20 checks.",
            f"GET {RUN_PATH}", VERIFYING, f"GET {RUN_PATH}/evidence", f"GET {DOWNLOAD}", f"GET {DOWNLOAD}",
            DELETING, *CLEANUP])
        self.assertEqual(service.waits, [5] * 20)

    def test_progress_needs_a_terminal_and_leaves_stdout_alone(self):
        results = []
        for err, lines in ((io.StringIO(), []), (Terminal(), [STARTED, REPLAYED, VERIFYING, DELETING])):
            service, code, out = self.run_cli(err)
            self.assertEqual((code, err.getvalue().splitlines()), (0, lines))
            result = json.loads(out)
            result.pop("elapsedMs")
            results.append((result, service.events, service.waits))
        self.assertEqual(*results)

    def test_progress_on_failure_makes_no_early_claims(self):
        checks = [f"Still active after {n} checks." for n in range(10, fe.POLLS, 10)]
        for fault, lines in (("replay", []), ("terminal", [REPLAYED]), ("stuck", [REPLAYED, *checks])):
            with self.subTest(fault):
                err = Terminal()
                service, code, out = self.run_cli(err, fault)
                self.assertEqual((code, out, service.events[-2:]), (1, "", CLEANUP))
                shown = err.getvalue().splitlines()
                self.assertEqual(shown[:-1], [STARTED, *lines, DELETING])
                self.assertIn("revocation confirmed", shown[-1])
                for secret in (TRIAL, RUN, FILE, SECRET):
                    self.assertNotIn(secret, err.getvalue())

    def test_broken_progress_never_interrupts_requests_or_cleanup(self):
        expected = self.run_cli(io.StringIO())[0].events
        for err in (BrokenTerminal(), None):
            with self.subTest(err):
                service, code, out = self.run_cli(err)
                self.assertEqual((code, service.events), (0, expected))
                self.assertTrue(json.loads(out)["tokenRevoked"])
        service, show = FakeService(self, "terminal"), mock.Mock(side_effect=OSError(SECRET))
        with self.assertRaisesRegex(fe.TrialError, "Run ended without success") as caught:
            fe.run_free_sample(service.send, service.waits.append, show=show)
        show.assert_called_with(DELETING)
        self.assertTrue(caught.exception.revoked)
        self.assertEqual(service.events[-2:], CLEANUP)

    def test_transport_pins_origin_and_tls_ignores_proxies_and_caps_reads(self):
        response = mock.Mock(status=302)
        response.read1.side_effect = [b"abc", b""]
        with mock.patch.dict(os.environ, {"HTTPS_PROXY": "http://proxy.invalid"}), \
                mock.patch("http.client.HTTPSConnection") as connection:
            connection.return_value.getresponse.return_value = response
            self.assertEqual(fe.https_send("GET", "/v1/x", {"A": "b"}, None, 10), (302, b"abc"))
        connection.assert_called_once_with("primitivesystems.dev", 443, timeout=15, context=mock.ANY)
        context = connection.call_args.kwargs["context"]
        self.assertEqual((context.check_hostname, context.verify_mode), (True, ssl.CERT_REQUIRED))
        connection.return_value.request.assert_called_once_with("GET", "/v1/x", body=None, headers={"A": "b"})
        self.assertEqual(response.read1.call_args_list[0], mock.call(11))
        connection.return_value.close.assert_called_once()

    def check_local(self, save):
        out, err = io.StringIO(), io.StringIO()
        with tempfile.TemporaryDirectory() as parent, mock.patch.object(tempfile, "tempdir", parent), \
                mock.patch("socket.socket") as network, mock.patch.object(fe, "save_export", side_effect=save) as saves, \
                contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = fe.main(["--check-local"])
            self.assertEqual(os.listdir(parent), [])
        network.assert_not_called()
        self.assertTrue(all(call.args[0].startswith(parent) for call in saves.call_args_list))
        self.assertNotIn(parent, out.getvalue() + err.getvalue())
        return code, out.getvalue(), err.getvalue(), saves.call_count

    def test_local_check_compares_request_ids(self):
        code, out, err, saves = self.check_local(fe.save_export)
        self.assertEqual((code, err, saves, out.count("\n")), (0, "", 4, 1))
        self.assertEqual(json.loads(out), {"exercise": "local-retry", "rows": 200, "bytes": 1593,
                                           "sha256": DIGEST, "sameIdWrites": 1, "changedIdWrites": 2})

    def test_local_failure_cleans_up_and_hides_details(self):
        save = fe.save_export
        for error in (OSError, KeyboardInterrupt):
            def broken(path, *rest):
                save(path, *rest)
                raise error(SECRET + path)
            code, out, err, saves = self.check_local(broken)
            self.assertEqual((code, out, saves), (1, "", 1))
            self.assertEqual(err, "Local check incomplete. Nothing was sent. Temporary files may remain.\n")

    def test_same_id_rejects_changed_input(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "test.db")
            self.assertEqual([fe.save_export(path, "a", CSV) for _ in range(2)], ["saved", "already saved"])
            with self.assertRaisesRegex(fe.TrialError, "different input"):
                fe.save_export(path, "a", CSV.replace(*SWAPS["total"]))
            with fe.open_export_db(path) as db:
                self.assertEqual(db.execute("SELECT csv FROM exports").fetchall(), [(CSV,)])

    def test_modes_stay_separate(self):
        local, hosted = "--check-local", "--run-free-sample"
        for argv in ([], ["--help"], [local, hosted], [hosted, local], [local, local], [local + "=1"], [local, "x"]):
            with self.subTest(argv), mock.patch.object(fe, "run_local_check") as check, \
                    mock.patch.object(fe, "https_send") as send, contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(fe.main(argv), 0 if argv in ([], ["--help"]) else 2)
                check.assert_not_called()
                send.assert_not_called()


@unittest.skipUnless(sys.platform in ("darwin", "linux"), "CSV saving requires macOS or Linux")
class SaveCsvTest(unittest.TestCase):
    flags = ["--run-free-sample", "--save-csv"]
    target = "report.csv"

    def setUp(self):
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(contextlib.chdir(folder))

    def invoke(self, args, *faults, on_flush=None, short=False):
        service = FakeService(self, *faults)
        out, err = io.StringIO(), io.StringIO()
        observations, flushed = [], []
        if short:
            write = out.write
            out.write = lambda text: write(text[:12])

        def send(*args, **kwargs):
            observations.append((out.getvalue(), os.listdir()))
            return service.send(*args, **kwargs)

        def flush():
            if out.getvalue() and not flushed:
                flushed.append((out.getvalue(), list(service.events), os.listdir()))
                if on_flush:
                    on_flush()

        with mock.patch.object(fe, "https_send", send), mock.patch.object(fe.time, "sleep"), \
                mock.patch.object(out, "flush", flush), contextlib.redirect_stdout(out), \
                contextlib.redirect_stderr(err):
            code = fe.main(args)
        text, message = out.getvalue(), err.getvalue()
        for private in (TRIAL, RUN, SECRET, FILE, VERSION, os.getcwd(), "id,total"):
            self.assertNotIn(private, text + message)
        self.assertEqual(observations, [("", [])] * len(service.events))
        self.assertLessEqual(service.events.count("POST /v1/trials"), 1)
        self.assertLessEqual(service.events.count(f"POST {JOB}"), 2)
        if service.events and not faults:
            self.assertEqual(service.events, [
                "POST /v1/trials", f"POST {JOB}", f"POST {JOB}", f"GET {RUN_PATH}", f"GET {RUN_PATH}",
                f"GET {RUN_PATH}/evidence", f"GET {DOWNLOAD}", f"GET {DOWNLOAD}", *CLEANUP])
            if text and not short:
                self.assertEqual(flushed, [(text, service.events, [])])
                result = json.loads(text)
                self.assertIs(type(result.pop("elapsedMs")), int)
                self.assertEqual(result, {
                    "backend": "fixture", "rows": 200, "attempts": [42, 0], "replayMatched": True,
                    "writes": 1, "bytes": 1593, "sha256": DIGEST, "anonymousStatus": 401,
                    "costMicroUsd": 0, "queueMs": 12, "executionMs": 340,
                    "deletionRequested": True, "tokenRevoked": True})
        return code, text, message, service.events

    def test_reject_before_any_request(self):
        Path(self.target).write_bytes(b"keep")
        Path("dir.csv").mkdir()
        os.symlink(self.target, "link.csv")
        os.symlink("absent", "dangling.csv")
        names = ("", "bad", "_a.csv", "-a.csv", ".a.csv", "a b.csv", "a.CSV", "a.csv\n",
                 "a/b.csv", "a\\b.csv", "é.csv", "a" * 125 + ".csv", self.target, "dir.csv",
                 "link.csv", "dangling.csv", os.path.abspath("new.csv"))
        save = ["--save-csv", "new.csv"]
        for args in [self.flags, save, ["--check-local", *save], [*save, "--run-free-sample"],
                     [*self.flags, "new.csv", *save], *[self.flags + [name] for name in names]]:
            with self.subTest(args=args):
                code, _, _, events = self.invoke(args)
                self.assertNotEqual(code, 0)
                self.assertFalse(events)
        self.assertEqual(Path(self.target).read_bytes(), b"keep")
        self.assertCountEqual(os.listdir(), [self.target, "dir.csv", "link.csv", "dangling.csv"])

    def test_private_csv_after_receipt(self):
        name = "9-A._" + "a" * 119 + ".csv"  # 128 characters.
        code, text, _, events = self.invoke(self.flags + [name])
        self.assertEqual(code, 0)
        self.assertTrue(events)
        self.assertTrue(text)
        self.assertEqual(os.listdir(), [name])
        self.assertEqual(Path(name).read_bytes(), CSV)
        self.assertEqual(os.stat(name).st_mode & 0o777, 0o600)

    def test_no_receipt_or_file_without_verification(self):
        for fault in ("admission", "public", "corrupt", "total", "cleanup-limit", "revocation"):
            with self.subTest(fault=fault):
                code, text, _, events = self.invoke(self.flags + [self.target], fault)
                self.assertEqual((code, text, os.listdir()), (1, "", []))
                self.assertEqual(events.count("POST /v1/trials"), 1)

    def test_late_collision_keeps_receipt_and_existing_file(self):
        path = Path(self.target)
        code, text, message, _ = self.invoke(
            self.flags + [self.target], on_flush=lambda: path.write_bytes(b"keep"))
        self.assertEqual(code, 1)
        self.assertTrue(text)
        self.assertIn("Do not rerun", message)
        self.assertEqual(os.listdir(), [self.target])
        self.assertEqual(path.read_bytes(), b"keep")

    def test_lost_output_is_reported_and_interrupt_stops_the_save(self):
        for fault in (KeyboardInterrupt, BrokenPipeError, None):
            with self.subTest(fault=fault):
                fail = mock.Mock(side_effect=fault(SECRET)) if fault else None
                code, _, message, _ = self.invoke(
                    self.flags + [self.target], on_flush=fail, short=fault is None)
                self.assertEqual(code, 1)
                self.assertIn("Do not rerun", message)
                if fail:
                    fail.assert_called_once_with()
                if fault is not KeyboardInterrupt:
                    self.assertEqual(Path(self.target).read_bytes(), CSV)
                    Path(self.target).unlink()
                self.assertFalse(os.listdir())


if __name__ == "__main__":
    unittest.main()
