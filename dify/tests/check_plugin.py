"""Run from the plugin project or unpacked package with Python 3.12."""
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path.cwd()))
from dify_plugin import DifyPluginEnv
from dify_plugin.core.plugin_registration import PluginRegistration
from dify_plugin.errors.tool import ToolProviderCredentialValidationError

import primitive_api as api


RUN = "run_" + "a" * 32
CREDENTIAL = {"api_key": "synthetic-test-value"}


class PluginTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.registry = PluginRegistration(DifyPluginEnv())
        cls.provider = cls.registry.get_tool_provider_cls("primitive_runs")()
        cls.tool = cls.registry.get_tool_cls("primitive_runs", "get_run").from_credentials(CREDENTIAL)

    def setUp(self):
        mock = patch.object(api, "HTTPSConnection")
        self.connection = mock.start()
        self.addCleanup(mock.stop)
        self.http = self.connection.return_value
        self.response = self.http.getresponse.return_value
        self.response.status = 200

    def invoke(self, status="succeeded", **options):
        self.response.read.return_value = json.dumps({
            "id": RUN, "status": status, "output": {"count": 42},
            "contentExpiresAt": "2030-01-01T00:00:00Z",
            "message": "private", "artifacts": [{"id": "private"}],
        }).encode()
        messages = list(self.tool.invoke({"run_id": RUN, **options}))
        self.assertEqual(len(messages), 2)
        variable, record = [m.message for m in messages]
        self.assertEqual((variable.variable_name, variable.variable_value), ("status", status))
        return record.json_object

    def test_provider_and_scope(self):
        schema = self.registry.tools_configuration[0].credentials_schema[0]
        self.assertEqual(schema.type.value, "secret-input")
        self.response.read.return_value = b'{"scopes":["read"]}'
        self.provider.validate_credentials(CREDENTIAL)
        self.assertEqual(self.http.request.call_args.args, ("GET", "/v1/me"))
        self.response.read.return_value = b'{"scopes":["run"]}'
        with self.assertRaises(ToolProviderCredentialValidationError):
            self.provider.validate_credentials(CREDENTIAL)

    def test_single_read_and_default_redaction(self):
        self.assertEqual(self.invoke(), {"run_id": RUN, "status": "succeeded"})
        self.connection.assert_called_once_with("primitivesystems.dev", timeout=10)
        self.http.request.assert_called_once_with(
            "GET", "/v1/runs/" + RUN, headers={
                "Authorization": "Bearer " + CREDENTIAL["api_key"], "Accept": "application/json",
            },
        )
        self.http.close.assert_called_once()

    def test_pending_and_unsuccessful_never_return_output(self):
        for status in ("queued", "starting", "running", "retry_wait", "cancel_requested",
                       "failed", "timed_out", "cancelled"):
            self.assertEqual(self.invoke(status, include_output=True),
                             {"run_id": RUN, "status": status})

    def test_explicit_output_only(self):
        self.assertNotIn("output", self.invoke(include_output="false"))
        self.assertEqual(self.invoke(include_output=True), {
            "run_id": RUN, "status": "succeeded", "output": {"count": 42},
            "content_expires_at": "2030-01-01T00:00:00Z",
        })

    def test_expired_content_preserves_succeeded_status(self):
        self.response.read.return_value = json.dumps({
            "id": RUN, "status": "succeeded", "output": None,
            "contentExpiresAt": "2020-01-01T00:00:00Z",
        }).encode()
        result = list(self.tool.invoke({"run_id": RUN, "include_output": True}))[1].message.json_object
        self.assertEqual(result["status"], "succeeded")
        self.assertIsNone(result["output"])

    def test_bad_id_is_local(self):
        for value in (None, RUN + "/logs", "not-a-run"):
            with self.assertRaises(api.PrimitiveError):
                list(self.tool.invoke({"run_id": value}))
        self.connection.assert_not_called()

    def test_http_error_never_reads_or_repeats(self):
        for status in (302, 401, 403, 404, 429, 503):
            self.response.status = status
            self.http.request.reset_mock()
            with self.assertRaises(api.PrimitiveError):
                list(self.tool.invoke({"run_id": RUN}))
            self.http.request.assert_called_once()
            self.response.read.assert_not_called()

    def test_reject_malformed_or_wrong_run(self):
        for body in (b"not JSON", b"[]", b'{"id":"wrong","status":"running"}',
                     json.dumps({"id": RUN, "status": "unknown"}).encode()):
            self.response.read.return_value = body
            with self.assertRaises(api.PrimitiveError):
                list(self.tool.invoke({"run_id": RUN}))

    def test_transport_failure_is_redacted(self):
        self.http.getresponse.side_effect = TimeoutError("synthetic-private-detail")
        with self.assertRaises(api.PrimitiveError) as err:
            list(self.tool.invoke({"run_id": RUN}))
        self.assertNotIn("synthetic-private-detail", str(err.exception))
        self.http.close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
