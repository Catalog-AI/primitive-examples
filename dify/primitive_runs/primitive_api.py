"""Read the hosted Primitive API without retrying or following redirects."""
import json
import re
from http.client import HTTPException, HTTPSConnection

MAX_BYTES = 16 * 1024 * 1024
STATUSES = {
    "queued", "starting", "running", "retry_wait", "cancel_requested",
    "succeeded", "failed", "timed_out", "cancelled",
}


class PrimitiveError(Exception):
    pass


def _get(api_key, path):
    if not isinstance(api_key, str) or not re.fullmatch(r"[!-~]+", api_key):
        raise PrimitiveError("Configure a Primitive project key.")
    connection = HTTPSConnection("primitivesystems.dev", timeout=10)
    try:
        connection.request("GET", "/v1/" + path, headers={
            "Authorization": "Bearer " + api_key,
            "Accept": "application/json",
        })
        response = connection.getresponse()
        if response.status in (401, 403):
            raise PrimitiveError("Check the project key and its read permission.")
        if response.status == 404:
            raise PrimitiveError("Check the run ID, project and environment.")
        if response.status != 200:
            raise PrimitiveError(f"Primitive returned HTTP {response.status}. Check the same run later.")
        body = response.read(MAX_BYTES + 1)
        if len(body) > MAX_BYTES:
            raise PrimitiveError("Primitive response exceeded the size limit.")
        data = json.loads(body)
        if not isinstance(data, dict):
            raise PrimitiveError("Unexpected Primitive response.")
        return data
    except (HTTPException, OSError, ValueError, RecursionError):
        raise PrimitiveError("Could not read a valid response from Primitive.") from None
    finally:
        connection.close()


def validate_key(api_key):
    scopes = _get(api_key, "me").get("scopes")
    if not isinstance(scopes, list) or "read" not in scopes:
        raise PrimitiveError("Use a project key with read permission.")


def get_run(api_key, run_id, include_output=False):
    if not isinstance(run_id, str) or not re.fullmatch(r"run_[0-9a-f]{32}", run_id):
        raise PrimitiveError("Use the exact run ID from the submission receipt.")
    data = _get(api_key, "runs/" + run_id)
    status = data.get("status")
    if data.get("id") != run_id or not isinstance(status, str) or status not in STATUSES:
        raise PrimitiveError("Unexpected run ID or status in the Primitive response.")
    result = {"run_id": run_id, "status": status}
    if include_output is True and status == "succeeded":
        if "output" not in data:
            raise PrimitiveError("Primitive did not return an output field.")
        result.update(output=data["output"], content_expires_at=data.get("contentExpiresAt"))
    return result
