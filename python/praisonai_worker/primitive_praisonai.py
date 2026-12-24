"""Read one previously approved Primitive run without exposing job controls."""

import http.client
import json
import math
import re
from collections.abc import Callable, Sequence

from praisonaiagents.tools.base import BaseTool

__all__ = ["PrimitiveRunTool"]


class PrimitiveRunTool(BaseTool):
    """Check the saved Primitive run once and return its status and any approved final numbers.

    Use a project key with only the read scope. Without result_fields the
    tool returns status alone. Only selected top-level numbers can be shared.
    """

    name = "primitive_run_status"
    # The registry uses name. The completion formatter looks up callables by __name__.
    __name__ = name
    description = (
        "Check the saved Primitive run once and return its status and any approved final numbers."
    )
    restart_safe = True

    # PraisonAI discovers a zero-argument instance. It never holds a user's receipt.
    _reader: Callable[[], dict] | None = None
    _fields: tuple[str, ...] = ()

    @classmethod
    def for_local(
        cls, read_status: Callable[[], dict], *, result_fields: Sequence[str] = ()
    ) -> "PrimitiveRunTool":
        """Bind a trusted app lookup for one owner, request, input and revision."""
        if not callable(read_status):
            raise ValueError("Provide a local status lookup")

        def lookup():
            try:
                return read_status()
            except Exception:
                # Application errors can include IDs, query text or private paths.
                raise ValueError("Could not check the approved local request") from None

        tool = cls()
        tool._reader = lookup
        tool._fields = _fields(result_fields)
        return tool

    @classmethod
    def for_run(
        cls,
        *,
        api_key: str,
        project_id: str,
        run_id: str,
        version_id: str,
        result_fields: Sequence[str] = (),
    ) -> "PrimitiveRunTool":
        """Create a new reader for a server-authorized receipt and a read-only key."""
        tool = cls()
        tool._reader = _HostedRun(api_key, project_id, run_id, version_id)
        tool._fields = _fields(result_fields)
        return tool

    def run(self) -> dict:
        """Check one job. Never submit, cancel or retry it."""
        if self._reader is None:
            raise ValueError("Bind an approved job in the application before checking it")
        run = self._reader()
        if not isinstance(run, dict):
            raise ValueError("Unexpected Primitive run state")
        status = run.get("status")
        if status in (
            "pending",
            "queued",
            "starting",
            "running",
            "retry_wait",
            "cancel_requested",
            "cancelled",
            "failed",
            "timed_out",
        ):
            return {"status": status}
        if status != "succeeded":
            raise ValueError("Unexpected Primitive run state")
        if not self._fields:
            return {"status": status}
        output = run.get("output")
        selected = {}
        for field in self._fields:
            value = output.get(field) if isinstance(output, dict) else None
            if type(value) is not int and not (type(value) is float and math.isfinite(value)):
                raise ValueError("Missing or non-numeric Primitive result field")
            selected[field] = value
        return {"status": status, "output": selected}


def _fields(names: Sequence[str]) -> tuple[str, ...]:
    if isinstance(names, str) or not isinstance(names, Sequence):
        raise ValueError("Provide a sequence of field names")
    fields = tuple(names)
    if not all(isinstance(f, str) and f for f in fields):
        raise ValueError("Provide a sequence of field names")
    return fields


class _HostedRun:
    def __init__(self, api_key: str, project_id: str, run_id: str, version_id: str):
        for prefix, value in (("prj", project_id), ("run", run_id), ("ver", version_id)):
            if not isinstance(value, str) or not re.fullmatch(prefix + r"_[0-9a-f]{32}", value):
                raise ValueError("Invalid Primitive receipt")
        if not isinstance(api_key, str) or not re.fullmatch(r"[a-zA-Z0-9_.-]{16,256}", api_key):
            raise ValueError("Provide a Primitive read key")
        self._key = api_key
        self._project_id = project_id
        self._run_id = run_id
        self._version_id = version_id

    def _get(self, path: str) -> dict:
        connection = http.client.HTTPSConnection("primitivesystems.dev", timeout=10)
        try:
            connection.request("GET", "/v1/" + path, headers={"Authorization": "Bearer " + self._key})
            response = connection.getresponse()
            if response.status != 200:
                raise RuntimeError(f"Primitive read failed (HTTP {response.status})")
            limit = 2 * 1024 * 1024
            body = response.read(limit + 1)
            if len(body) > limit:
                raise ValueError
            data = json.loads(body)
            if not isinstance(data, dict):
                raise ValueError
            return data
        except (OSError, ValueError, http.client.HTTPException, RecursionError):
            raise RuntimeError("Could not read Primitive response") from None
        finally:
            connection.close()

    def __call__(self) -> dict:
        me = self._get("me")
        if me.get("projectId") != self._project_id or me.get("scopes") != ["read"]:
            raise ValueError("Expected a read-only key for the saved project")
        run = self._get("runs/" + self._run_id)
        if run.get("id") != self._run_id or run.get("versionId") != self._version_id:
            raise ValueError("Primitive run does not match the saved receipt")
        if run.get("status") == "pending":
            raise ValueError("Unexpected Primitive run state")
        finished = run.get("finishedAt")
        if run.get("status") == "succeeded" and (not isinstance(finished, str) or not finished.strip()):
            raise ValueError("Incomplete Primitive run")
        return run
