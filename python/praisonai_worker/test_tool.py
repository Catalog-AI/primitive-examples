"""Exercise the actual read path with synthetic responses and no network."""

import json
from unittest.mock import Mock, call, patch

import pytest
from praisonaiagents.tools.registry import ToolRegistry
from praisonai_tools import get_tool_names
from primitive_praisonai import PrimitiveRunTool

RECEIPT = dict(
    api_key="offline-placeholder",
    run_id="run_" + "a" * 32,
    project_id="prj_" + "b" * 32,
    version_id="ver_" + "c" * 32,
)
ME = {"projectId": RECEIPT["project_id"], "scopes": ["read"]}
RUN = {
    "id": RECEIPT["run_id"],
    "versionId": RECEIPT["version_id"],
    "status": "succeeded",
    "finishedAt": "2026-01-02T00:00:00Z",
    "output": {"trials": 100000, "stockouts": 49415, "note": "private"},
}


def response(data):
    reply = Mock(status=200)
    reply.read.return_value = json.dumps(data).encode()
    return reply


@pytest.fixture
def transport():
    with patch("http.client.HTTPSConnection") as connection:
        yield connection


def test_discovery_and_read_once(transport):
    assert "primitive_run_status" in get_tool_names()
    found = ToolRegistry().get("primitive_run_status")
    assert isinstance(found, PrimitiveRunTool)
    with pytest.raises(ValueError, match="Bind"):
        found.run()
    transport.assert_not_called()
    tool = PrimitiveRunTool.for_run(**RECEIPT, result_fields=["stockouts"])
    assert tool.restart_safe
    assert tool.get_schema()["function"]["parameters"]["properties"] == {}
    client = transport.return_value
    client.getresponse.side_effect = [response(ME), response(RUN)]
    result = tool.safe_run()
    assert result.success
    assert result.output == {"status": "succeeded", "output": {"stockouts": 49415}}
    assert transport.call_args_list == [call("primitivesystems.dev", timeout=10)] * 2
    headers = {"Authorization": "Bearer " + RECEIPT["api_key"]}
    assert client.request.call_args_list == [
        call("GET", "/v1/me", headers=headers),
        call("GET", "/v1/runs/" + RUN["id"], headers=headers),
    ]
    assert client.close.call_count == 2


@pytest.mark.parametrize("change", [{"projectId": "prj_" + "0" * 32}, {"scopes": ["read", "run"]}])
def test_rejects_wrong_project_or_scope_before_run_read(transport, change):
    client = transport.return_value
    client.getresponse.return_value = response(ME | change)
    with pytest.raises(ValueError, match="read-only"):
        PrimitiveRunTool.for_run(**RECEIPT).run()
    assert client.request.call_count == 1


@pytest.mark.parametrize(
    "status",
    [
        "queued",
        "starting",
        "running",
        "retry_wait",
        "cancel_requested",
        "failed",
        "cancelled",
        "timed_out",
    ],
)
def test_only_success_can_return_fields(transport, status):
    transport.return_value.getresponse.side_effect = [response(ME), response(RUN | {"status": status})]
    assert PrimitiveRunTool.for_run(**RECEIPT, result_fields=["trials"]).run() == {"status": status}


@pytest.mark.parametrize(
    "change",
    [
        {"id": "run_" + "0" * 32},
        {"versionId": "ver_" + "0" * 32},
        {"finishedAt": None},
        {"status": "unknown"},
        {"status": "pending"},
        {"output": {}},
        {"output": {"trials": True}},
        {"output": {"trials": ["private"]}},
    ],
)
def test_rejects_mismatch_or_incomplete_result(transport, change):
    transport.return_value.getresponse.side_effect = [response(ME), response(RUN | change)]
    result = PrimitiveRunTool.for_run(**RECEIPT, result_fields=["trials"]).safe_run()
    assert not result.success and result.output is None and "private" not in result.error


def test_default_returns_only_status(transport):
    transport.return_value.getresponse.side_effect = [response(ME), response(RUN)]
    assert PrimitiveRunTool.for_run(**RECEIPT).run() == {"status": "succeeded"}


def test_read_failure_does_not_surface_response_body(transport):
    reply = response({"error": "private"})
    reply.status = 403
    transport.return_value.getresponse.return_value = reply
    result = PrimitiveRunTool.for_run(**RECEIPT).safe_run()
    assert not result.success and result.error == "Primitive read failed (HTTP 403)"
    reply.read.assert_not_called()


def test_malformed_read_does_not_expose_content(transport):
    reply = Mock(status=200)
    reply.read.return_value = b"private"
    transport.return_value.getresponse.return_value = reply
    result = PrimitiveRunTool.for_run(**RECEIPT).safe_run()
    assert not result.success and result.error == "Could not read Primitive response"


def test_local_status_stays_bound_to_one_reader(transport):
    found = ToolRegistry().get("primitive_run_status")
    first = Mock(return_value={"status": "pending"})
    second = Mock(return_value=RUN)
    a = found.for_local(first)
    b = found.for_local(second, result_fields=("trials",))
    assert a.run() == {"status": "pending"}
    assert b.run() == {"status": "succeeded", "output": {"trials": 100000}}
    first.assert_called_once_with()
    second.assert_called_once_with()
    with pytest.raises(ValueError, match="Bind"):
        found.run()
    transport.assert_not_called()


def test_private_local_errors_and_non_numbers_stay_out_of_results(transport):
    lookup = Mock(side_effect=RuntimeError("private account reference"))
    result = PrimitiveRunTool.for_local(lookup).safe_run()
    assert not result.success and "private" not in result.error
    for value in (True, "private", None, float("nan"), float("inf")):
        bound = PrimitiveRunTool.for_local(
            lambda: {"status": "succeeded", "output": {"count": value}},
            result_fields=("count",),
        )
        assert not bound.safe_run().success
    transport.assert_not_called()


def test_agent_can_offer_and_call_the_bound_tool(transport):
    from praisonaiagents import Agent
    from praisonaiagents.tools.schema import build_tool_definition

    read = Mock(return_value=RUN)
    tool = PrimitiveRunTool.for_local(read, result_fields=("stockouts",))
    agent = Agent(name="Stock", tools=[tool])
    # Manual invocation alone passes even if the completion omits the tool.
    assert agent._format_tools_for_completion() == [tool.get_schema()]
    assert build_tool_definition(tool) == tool.get_schema()
    read.assert_not_called()
    assert agent.execute_tool(tool.name, {}) == {
        "status": "succeeded",
        "output": {"stockouts": 49415},
    }
    read.assert_called_once_with()
    transport.assert_not_called()
