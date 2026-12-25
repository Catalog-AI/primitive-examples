"""Exercise the application without running a worker, model or HTTP client."""

import json
import subprocess
import unittest
from importlib.util import find_spec
from unittest.mock import Mock, patch

import main

PAYLOAD = b'{ "seed": 2026, "stock": 350, "trials": 10000 }\n'
PENDING = {"id": "winter-1", "status": "pending"}
READY = {"id": "winter-1", "status": "succeeded"}


class ForecastTest(unittest.TestCase):
    def setUp(self):
        self.sample = self.enterContext(patch.object(main, "SAMPLE")).read_bytes
        self.sample.return_value = PAYLOAD
        self.run = self.enterContext(patch.object(main, "run"))

    def respond(self, *values):
        self.run.side_effect = [Mock(stdout=json.dumps(value).encode()) for value in values]

    def actions(self):
        actions = []
        for args, kwargs in self.run.call_args_list:
            node, filename, action, plan_id = args[0]
            self.assertEqual((node, filename, plan_id), ("node", str(main.WORKER), "winter-1"))
            self.assertEqual(kwargs["input"], PAYLOAD)
            actions.append(action)
        return actions

    def test_no_approval_or_changed_plan(self):
        for answer in [False, "yes", 1]:
            self.assertEqual(main.forecast(approve=lambda _: answer), {"status": "declined"})
        self.sample.return_value = PAYLOAD.replace(b"350", b"351")
        self.assertEqual(main.forecast(approve=lambda _: self.fail()), {"status": "wrong_plan"})
        self.run.assert_not_called()

    def test_lost_save_reply_then_read(self):
        self.run.side_effect = subprocess.TimeoutExpired("node", 10)
        self.assertEqual(main.forecast(approve=lambda _: True)["status"], "unconfirmed")
        self.respond(PENDING)
        self.assertEqual(main.forecast(), PENDING)
        self.assertEqual(self.actions(), ["request", "confirm"])

    def test_stop_before_result(self):
        self.respond({**READY, "status": "conflict"}, {**READY, "id": "wrong"})
        self.assertEqual(main.forecast()["status"], "conflict")
        self.assertEqual(main.forecast()["status"], "unconfirmed")
        self.assertEqual(self.actions(), ["confirm", "confirm"])

    def test_only_return_checked_counts(self):
        result = {"trials": 10_000, "stockouts": 623, "totalShortfall": 9774}
        self.respond(READY, result, READY, {**result, "stockouts": True})
        self.assertEqual(main.forecast(), {**READY, "months_simulated": 10_000, "months_out_of_stock": 623})
        self.assertEqual(main.forecast()["status"], "unconfirmed")
        self.assertEqual(self.actions(), ["confirm", "result-checked"] * 2)

    @unittest.skipUnless(find_spec("strands"), "install requirements.txt to test the SDK")
    def test_separate_strands_sessions(self):
        proposal = main.make_agent(proposing=True)
        self.assertEqual(proposal.tool_names, ["propose_forecast"])
        self.assertEqual(proposal.tool.propose_forecast()["status"], "success")
        self.assertEqual(main.make_agent().tool_names, ["read_forecast"])
        self.run.assert_not_called()
        self.respond(PENDING, PENDING)
        self.assertEqual(main.dispatch("ask", lambda _: True), PENDING)
        self.assertEqual(main.dispatch("read", lambda _: self.fail()), PENDING)
        self.assertEqual(self.actions(), ["request", "confirm"])
