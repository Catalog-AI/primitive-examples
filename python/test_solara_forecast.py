"""Drive the real widgets without a browser, credentials or remote requests."""

import json
import tempfile
import unittest
from contextlib import closing, contextmanager
from pathlib import Path
from unittest.mock import Mock, patch

import ipyvuetify as v
import solara

import solara_demo as demo
from forecasts import connect, initialize, record_stock
from solara_forecast import Forecast
from test_forecasts import ANSWER, RUN, TARGET, Fixture


@contextmanager
def panel(element):
    _, rc = solara.render_fixed(element, handle_error=False)
    try:
        yield rc
    finally:
        rc.close()


def click(rc, text):
    rc.find(v.Btn, children=[text]).wait_for(timeout=5).widget.click()


def check_success(rc):
    rc.find(
        v.Alert, type="success", children=["Stock ran out in 49,415 of 100,000 months."]
    ).wait_for(timeout=5)


class PanelTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "stock.sqlite"

    def test_work_while_panel_closed(self):
        with patch.object(demo, "DATABASE", self.path):
            demo.init()
            with panel(demo.Page()) as rc:
                click(rc, "Start forecast")
                rc.find(v.Btn, children=["Recover receipt"]).wait_for(timeout=5)
            demo.work()
            with panel(demo.Page()) as rc:
                click(rc, "Recover receipt")
                click(rc, "Check result")
                check_success(rc)
            with closing(connect(self.path)) as db:
                rows = db.execute("SELECT answer FROM demo").fetchall()
                self.assertEqual([json.loads(row[0]) for row in rows], [ANSWER])

    def mount(self):
        return panel(
            Forecast(
                self.path,
                self.revision,
                reader=lambda: self.owner,
                approve=self.approve,
                get_api=lambda: self.service.api,
            )
        )

    def setup_client(self):
        self.owner = 9
        self.approve = Mock(return_value=True)
        self.service = Fixture()
        with closing(connect(self.path)) as db:
            initialize(db)
            self.revision = record_stock(db, self.owner, 37, 300, TARGET)
        transport = patch("http.client.HTTPSConnection", self.service.connection)
        transport.start()
        self.addCleanup(transport.stop)

    def test_inventory_client_recovers_only_on_request(self):
        self.setup_client()
        self.service.drop = True
        with self.mount() as rc:
            self.assertEqual(self.service.calls, [])
            click(rc, "Start forecast")
            rc.find(v.Btn, children=["Recover receipt"]).wait_for(timeout=5)
        self.approve.assert_called_once_with(9, self.revision, False)
        calls = self.service.calls.copy()
        with self.mount() as rc:
            self.assertEqual(self.service.calls, calls)
            click(rc, "Recover receipt")
            rc.find(v.Btn, children=["Check result"]).wait_for(timeout=5)
        self.approve.assert_called_with(9, self.revision, True)
        first, retry = self.service.requests
        self.assertEqual(first, retry)
        self.assertEqual(len(self.service.accepted), 1)
        calls = self.service.calls.copy()
        with self.mount() as rc:
            self.assertEqual(self.service.calls, calls)
            click(rc, "Check result")
            check_success(rc)
        with self.mount() as rc:
            check_success(rc)
        self.assertEqual(
            self.service.calls, calls + [("GET", "/v1/me"), ("GET", "/v1/runs/" + RUN)]
        )
        self.assertEqual(self.approve.call_count, 2)

    def test_stale_start_button_cannot_authorize_recovery(self):
        self.setup_client()
        self.service.drop = True
        with self.mount() as stale, self.mount() as first:
            click(first, "Start forecast")
            first.find(v.Btn, children=["Recover receipt"]).wait_for(timeout=5)
            click(stale, "Start forecast")
            stale.find(v.Btn, children=["Recover receipt"]).wait_for(timeout=5)
        self.approve.assert_called_once_with(9, self.revision, False)
        self.assertEqual(len(self.service.requests), 1)

    def test_recheck_permission_and_owner_at_click(self):
        self.setup_client()
        self.approve.return_value = False
        with self.mount() as rc:
            click(rc, "Start forecast")
            rc.find(v.Alert, type="warning").wait_for(timeout=5)
            self.owner = 10
            click(rc, "Start forecast")
            rc.find(v.Alert, children=["Forecast unavailable"]).wait_for(timeout=5)
        self.approve.assert_called_once_with(9, self.revision, False)
        self.assertEqual(self.service.calls, [])


if __name__ == "__main__":
    unittest.main()
