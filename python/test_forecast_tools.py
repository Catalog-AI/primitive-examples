"""Offline walkthrough. Pydantic AI TestModel calls tools without inference."""

import json
import tempfile
import unittest
from contextlib import closing
from dataclasses import replace
from pathlib import Path
from unittest.mock import patch

from pydantic_ai import DeferredToolRequests, models
from pydantic_ai.models.test import TestModel

from forecast_tools import Selection, reader, requester, resolve_request
from forecasts import MissingForecast, connect, initialize, record_stock, refresh
from inventory_api import Stopped
from test_forecasts import ANSWER, RUN, TARGET, Fixture


class ForecastToolsTest(unittest.TestCase):
    def setUp(self):
        self.enterContext(models.override_allow_model_requests(False))
        self.service = Fixture()
        self.enterContext(patch("http.client.HTTPSConnection", self.service.connection))
        path = Path(self.enterContext(tempfile.TemporaryDirectory())) / "stock.db"
        with closing(connect(path)) as db:
            initialize(db)
            revision = record_stock(db, 9, 37, 300, TARGET)
        self.selected = Selection(path, 9, revision)

    def read(self, selected):
        # Start a new conversation each time. The app supplies the signed-in owner.
        calls = self.service.calls.copy()
        result = reader.run_sync("Is it done?", deps=selected, model=TestModel())
        self.assertEqual(self.service.calls, calls)
        return json.loads(result.output)["forecast_status"]

    def test_defer_then_check_from_another_conversation(self):
        selected = self.selected
        proposal = requester.run_sync(
            "Forecast this item", deps=selected, model=TestModel()
        )
        pending = proposal.output
        self.assertIsInstance(pending, DeferredToolRequests)
        (call,) = pending.calls
        self.assertEqual(call.tool_name, "request_forecast")
        self.assertEqual(call.args_as_dict(), {})
        self.assertEqual(self.service.calls, [])

        # Simulate the operator approving the saved revision outside chat.
        resolved = resolve_request(
            pending, selected, self.service.api, approved_revision=selected.revision
        )
        resumed = requester.run_sync(
            message_history=proposal.all_messages(),
            deferred_tool_results=resolved,
            deps=selected,
            model=TestModel(),
        )
        self.assertEqual(
            json.loads(resumed.output)["request_forecast"], {"state": "pending"}
        )
        self.assertEqual(self.read(selected), {"state": "pending"})
        with closing(connect(selected.database)) as db:
            refresh(db, self.service.api, selected.owner, selected.revision)
        self.assertIn(("GET", "/v1/runs/" + RUN), self.service.calls)
        self.assertEqual(self.read(selected), {"state": "succeeded"})
        self.assertEqual(
            self.read(replace(selected, share_counts=True)),
            {
                "state": "succeeded",
                "stockouts": ANSWER["stockouts"],
                "trials": ANSWER["trials"],
            },
        )
        self.assertEqual(len(self.service.requests), 1)

    def test_denied_or_different_approval_cannot_submit(self):
        selected = self.selected
        pending = requester.run_sync(
            "Forecast", deps=selected, model=TestModel()
        ).output
        denied = resolve_request(
            pending, selected, self.service.api, approved_revision=None
        )
        self.assertEqual(list(denied.calls.values()), [{"state": "declined"}])
        with self.assertRaises(ValueError):
            resolve_request(
                pending, selected, self.service.api, approved_revision="other"
            )
        self.assertEqual(self.service.calls, [])

    def test_other_owner_and_replaced_revision(self):
        selected = self.selected
        pending = requester.run_sync(
            "Forecast", deps=selected, model=TestModel()
        ).output
        self.assertEqual(
            self.read(replace(selected, owner=8)), {"state": "unavailable"}
        )
        with closing(connect(selected.database)) as db:
            record_stock(db, 9, 37, 250, TARGET)
        with self.assertRaises(MissingForecast):
            resolve_request(
                pending, selected, self.service.api, approved_revision=selected.revision
            )
        self.assertEqual(self.read(selected), {"state": "unavailable"})
        self.assertEqual(self.service.calls, [])

    def test_two_approvals_race_while_the_first_reply_is_lost(self):
        selected = self.selected
        pending = requester.run_sync(
            "Forecast", deps=selected, model=TestModel()
        ).output

        def approve():
            return resolve_request(
                pending, selected, self.service.api, approved_revision=selected.revision
            )

        # Pause one approval during its quote, after it saw a ready revision.
        # Finish a second approval on another connection and lose its receipt.
        def interleave(path):
            self.service.on_call = None
            self.service.drop = True
            with self.assertRaises(Stopped):
                approve()

        self.service.on_call = interleave
        result = approve()
        self.assertEqual(list(result.calls.values()), [{"state": "unconfirmed"}])
        self.assertEqual(self.read(selected), {"state": "unconfirmed"})
        self.assertEqual(len(self.service.requests), 1)

    def test_lost_response_never_retries_from_chat(self):
        selected = self.selected
        pending = requester.run_sync(
            "Forecast", deps=selected, model=TestModel()
        ).output
        self.service.drop = True
        with self.assertRaises(Stopped):
            resolve_request(
                pending, selected, self.service.api, approved_revision=selected.revision
            )
        replay = resolve_request(
            pending, selected, self.service.api, approved_revision=selected.revision
        )
        self.assertEqual(list(replay.calls.values()), [{"state": "unconfirmed"}])
        self.assertEqual(self.read(selected), {"state": "unconfirmed"})
        result = requester.run_sync("Try again", deps=selected, model=TestModel())
        self.assertEqual(
            json.loads(result.output)["request_forecast"], {"state": "unconfirmed"}
        )
        self.assertEqual(len(self.service.requests), 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
