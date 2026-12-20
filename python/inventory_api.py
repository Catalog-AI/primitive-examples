"""A deliberately small server client for jobs/inventory.ts on Python 3.11+."""

import http.client
import json
import re
from dataclasses import dataclass


class Stopped(Exception):
    """A check failed. Messages here are local, never an upstream error body."""


def require(condition: bool, message: str = "Unexpected Jobs response") -> None:
    if not condition:
        raise Stopped(message)


def _identifier(value: object, prefix: str) -> bool:
    return isinstance(value, str) and bool(
        re.fullmatch(prefix + r"_[0-9a-f]{32}", value)
    )


@dataclass(frozen=True)
class Target:
    workspace: str
    project: str
    version: str

    def __post_init__(self):
        require(
            _identifier(self.workspace, "ws")
            and _identifier(self.project, "prj")
            and _identifier(self.version, "ver"),
            "Use the reviewed workspace, project and inventory version IDs",
        )


def _integer(value: object) -> bool:
    return type(value) is int and value >= 0


class Inventory:
    """Development only. Never accept a base URL, key or target from the browser."""

    def __init__(self, target: Target, key: str):
        require(
            isinstance(key, str) and bool(re.fullmatch(r"[a-zA-Z0-9_.-]{16,256}", key)),
            "Provide a server key",
        )
        self.target = target
        self._key = key

    def _request(self, path, body=None, key=None):
        # A fixed HTTPS origin, no redirected credentials, no automatic replay.
        conn = http.client.HTTPSConnection("primitivesystems.dev", timeout=8)
        headers = {
            "Authorization": "Bearer " + self._key,
            "Accept": "application/json",
            "User-Agent": "PrimitiveInventoryExample/1",
        }
        data = None
        if body is not None:
            data = json.dumps(body, separators=(",", ":"), allow_nan=False).encode()
            headers["Content-Type"] = "application/json"
        if key is not None:
            headers["Idempotency-Key"] = key
        try:
            conn.request("GET" if data is None else "POST", "/v1" + path, data, headers)
            response = conn.getresponse()
            status = response.status
            require(status == (202 if key else 200), f"Jobs HTTP {status}")
            kind = response.getheader("Content-Type", "").split(";")[0].strip().lower()
            require(kind == "application/json")
            limit = 2 * 1024 * 1024
            raw = response.read(limit + 1)
            size = response.getheader("Content-Length")
            require(len(raw) <= limit and (size is None or size == str(len(raw))))
            result = json.loads(raw.decode("utf-8"))
            require(isinstance(result, dict))
            return result
        except (OSError, http.client.HTTPException, ValueError, RecursionError):
            raise Stopped("Jobs reply unavailable or invalid") from None
        finally:
            conn.close()

    def _identity(self):
        me = self._request("/me")
        require(
            me.get("workspaceId") == self.target.workspace
            and me.get("projectId") == self.target.project
            and me.get("environment") == "development"
            and me.get("scopes") in (["read", "run"], ["run", "read"]),
            "Check the development project and read,run scopes",
        )

    def estimate(self) -> dict:
        self._identity()
        items = self._request("/jobs").get("items")
        require(isinstance(items, list))
        jobs = [
            j for j in items if isinstance(j, dict) and j.get("name") == "inventory"
        ]
        require(
            len(jobs) == 1 and jobs[0].get("activeVersionId") == self.target.version,
            "Inventory version missing or changed",
        )
        versions = jobs[0].get("versions")
        require(isinstance(versions, list))
        active = [
            v
            for v in versions
            if isinstance(v, dict) and v.get("id") == self.target.version
        ]
        settings = {"timeoutSeconds": 120, "maxAttempts": 2}
        require(
            len(active) == 1
            and active[0].get("active") is True
            and all(active[0].get(k) == v for k, v in settings.items()),
            "Check the inventory job settings",
        )
        quote = self._request("/estimates", settings)
        usage = self._request("/usage")
        rate = quote.get("microUsdPerSecond")
        hold = quote.get("reservedSeconds")
        available = usage.get("availableSeconds")
        budget = usage.get("remainingProjectSeconds")
        require(
            _integer(hold)
            and hold == 360
            and _integer(rate)
            and rate in (0, 100)
            and _integer(usage.get("microUsdPerSecond"))
            and usage.get("microUsdPerSecond") == rate
            and usage.get("currency") == "USD"
            and _integer(quote.get("maxCreditMicroUsd"))
            and quote.get("maxCreditMicroUsd") == rate * hold
            and _integer(available)
            and _integer(budget),
            "Review current pricing and project limits",
        )
        return {
            "reservedSeconds": hold,
            "maxCreditMicroUsd": rate * hold,
            "available": min(available, budget) >= hold,
        }

    def _submit_prechecked(self, stock: int, key: str) -> str:
        require(_integer(stock) and stock <= 10000)
        require(isinstance(key, str) and bool(re.fullmatch(r"[0-9a-f]{32}", key)))
        result = self._request(
            "/jobs/inventory/runs",
            {"input": {"stock": stock, "seed": 41, "trials": 100000}},
            "inventory/" + key,
        )
        self._receipt(result)
        return result["id"]

    def _receipt(self, result):
        require(
            _identifier(result.get("id"), "run")
            and result.get("job") == "inventory"
            and result.get("versionId") == self.target.version,
            "Check Runs before continuing. Unexpected inventory receipt",
        )

    def read(self, run: str) -> dict:
        require(_identifier(run, "run"))
        self._identity()
        result = self._request("/runs/" + run)
        self._receipt(result)
        require(result["id"] == run)
        return result
