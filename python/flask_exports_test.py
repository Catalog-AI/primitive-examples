"""Offline Flask tests. No server, project key or actual job."""

import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from flask import Flask, abort, has_request_context

from flask_exports import forecast_exports, initialize_exports
from forecasts import connect, record_stock
from test_forecasts import RUN, TARGET, Fixture


class Exports(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.db = Path(folder.name) / "shop.db"
        initialize_exports(self.db)
        with closing(connect(self.db)) as db:
            self.rev = record_stock(db, 9, 37, 300, TARGET)
        self.path = "/exports/" + self.rev
        self.csv = self.path + ".csv"
        self.owner = 9
        self.allowed = True
        self.service = Fixture()
        self.enterContext(patch("http.client.HTTPSConnection", self.service.connection))

    def app(self):
        def reader():
            if self.owner is None:
                abort(401)
            return self.owner

        def approver(revision):
            owner = reader()
            if not self.allowed:
                abort(403)
            return owner

        def make_client():
            self.assertFalse(has_request_context())
            return self.service.api

        app = Flask(__name__)
        app.testing = True
        app.register_blueprint(
            forecast_exports(
                self.db,
                reader=reader,
                approver=approver,
                make_client=make_client,
                still_approved=lambda owner, revision: self.allowed
                and (owner, revision) == (9, self.rev),
            )
        )
        return app

    def step(self, *flags, code=0):
        cli = self.app().test_cli_runner()
        result = cli.invoke(args=["exports", "step", self.rev, *flags])
        self.assertEqual(result.exit_code, code, (result.output, result.exception))
        return result.output.strip()

    def pending(self, *args, code=0):
        cli = self.app().test_cli_runner()
        result = cli.invoke(args=["exports", "pending", *args])
        self.assertEqual(result.exit_code, code, (result.output, result.exception))
        return result.output.splitlines()

    def test_pending_finds_only_requested_revisions_across_pages(self):
        self.assertEqual(self.pending(), [])  # Stock alone is not an export.
        client = self.app().test_client()
        revisions = []
        with closing(connect(self.db)) as db:
            for item in range(100, 121):
                self.owner = 9 + item % 2
                rev = record_stock(db, self.owner, item, 300, TARGET)
                self.assertEqual(client.post("/exports/" + rev).status_code, 202)
                revisions.append(rev)
        revisions.sort()
        first = [f"{rev} queued" for rev in revisions[:20]]
        cursor = revisions[19]
        self.assertEqual(self.pending(), first + [f"Continue with --after {cursor}"])
        self.assertEqual(self.pending("--after", cursor), [f"{revisions[20]} queued"])
        self.pending("--after", "bad", code=2)
        self.assertEqual(self.service.calls, [])

    def test_pending_does_not_create_a_missing_database(self):
        self.db = self.db.with_name("missing.db")
        self.pending(code=1)
        self.assertFalse(self.db.exists())

    def test_disconnected_browser_and_fresh_worker(self):
        client = self.app().test_client()
        self.assertEqual(client.get(self.csv).status_code, 404)
        client.post(self.path)  # The browser missed the first reply.
        self.assertEqual(self.pending(), [f"{self.rev} queued"])
        queued = self.app().test_client().post(self.path)
        self.assertEqual(queued.status_code, 202)
        self.assertEqual(queued.headers["Location"], self.csv)
        self.assertEqual(queued.json, {"state": "queued"})
        self.assertEqual(self.step(), "queued")
        self.assertEqual(self.service.calls, [])
        self.assertEqual(self.step("--submit"), "pending")
        calls = list(self.service.calls)
        self.assertEqual(self.step("--submit"), "pending")
        self.assertEqual(self.pending(), [f"{self.rev} pending"])
        waiting = client.get(self.csv)
        self.assertEqual(waiting.status_code, 202)
        self.assertEqual(waiting.headers["Retry-After"], "5")
        self.assertEqual(waiting.json, {"state": "pending"})
        self.assertEqual(self.service.calls, calls)
        self.assertEqual(self.step(), "succeeded")
        self.assertEqual(
            self.service.calls[len(calls) :],
            [
                ("GET", "/v1/me"),
                ("GET", "/v1/runs/" + RUN),
            ],
        )
        calls = list(self.service.calls)
        self.assertEqual(self.step(), "succeeded")
        self.assertEqual(self.pending(), [])
        download = self.app().test_client().get(self.csv)
        self.assertEqual(download.status_code, 200)
        self.assertEqual(download.mimetype, "text/csv")
        self.assertEqual(download.headers["Cache-Control"], "private, no-store")
        self.assertIn("attachment", download.headers["Content-Disposition"])
        self.assertEqual(
            download.data,
            (
                b"stock,trials,stockouts,total_shortfall\r\n"
                b"300,100000,49415,1319085\r\n"
            ),
        )
        self.owner = 10
        self.assertEqual(client.get(self.csv).status_code, 404)
        self.assertEqual(len(self.service.requests), 1)
        self.assertEqual(self.service.calls, calls)

    def test_revoked_approval_and_stock_transfer(self):
        client = self.app().test_client()
        self.owner = None
        self.assertEqual(client.get(self.csv).status_code, 401)
        self.owner = 10
        self.assertEqual(client.post(self.path).status_code, 404)
        self.owner = 9
        self.allowed = False
        self.assertEqual(client.post(self.path).status_code, 403)
        self.step("--submit", code=1)
        self.allowed = True
        client.post(self.path)
        self.allowed = False
        self.step("--submit", code=1)
        self.allowed = True
        with closing(connect(self.db)) as db:
            record_stock(db, 10, 37, 300, TARGET)
        self.step("--submit", code=1)
        self.assertEqual(self.pending(), [])
        for self.owner in [9, 10]:
            self.assertEqual(client.get(self.csv).status_code, 404)
        self.assertEqual(self.service.calls, [])

    def test_lost_provider_reply_stops_even_with_submit(self):
        client = self.app().test_client()
        client.post(self.path)
        self.service.drop = True
        self.step("--submit", code=1)
        self.assertEqual(len(self.service.accepted), 1)
        calls = list(self.service.calls)
        self.assertEqual(self.pending(), [f"{self.rev} unconfirmed"])
        self.assertEqual(self.step(), "unconfirmed")
        self.assertEqual(self.step("--submit"), "unconfirmed")
        for response in [client.post(self.path), client.get(self.csv)]:
            self.assertEqual(response.status_code, 409)
            self.assertNotIn("Retry-After", response.headers)
            self.assertEqual(response.json, {"state": "unconfirmed"})
        self.assertEqual(self.service.calls, calls)

    def test_transfer_during_submission_keeps_receipt_private(self):
        client = self.app().test_client()
        client.post(self.path)

        def transfer(path):
            if path == "/v1/jobs/inventory/runs":
                with closing(connect(self.db)) as db:
                    record_stock(db, 10, 37, 250, TARGET)

        self.service.on_call = transfer
        self.step("--submit", code=1)
        with closing(connect(self.db)) as db:
            receipt = db.execute(
                "SELECT run FROM forecasts WHERE revision=?", (self.rev,)
            ).fetchone()
        self.assertEqual(receipt["run"], RUN)
        self.assertEqual(self.pending(), [])
        for self.owner in [9, 10]:
            self.assertEqual(client.get(self.csv).status_code, 404)
        self.step(code=1)
        self.assertEqual(len(self.service.requests), 1)

    def test_malformed_output_and_terminal_failure_never_become_csv(self):
        client = self.app().test_client()
        client.post(self.path)
        self.step("--submit")
        self.service.detail["output"] = {"trials": "private error"}
        self.step(code=1)
        self.assertEqual(client.get(self.csv).status_code, 202)
        self.service.detail["status"] = "failed"
        self.assertEqual(self.step(), "failed")
        self.assertEqual(self.pending(), [])
        failed = client.get(self.csv)
        self.assertEqual(failed.status_code, 409)
        self.assertEqual(failed.json, {"state": "failed"})
        self.assertNotIn("Content-Disposition", failed.headers)


if __name__ == "__main__":
    unittest.main()
