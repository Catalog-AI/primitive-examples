"""Measure one run without putting a project key or raw API reply in Jupyter."""

import getpass
import hashlib
import json
import re
import sys
import warnings
from datetime import datetime, timedelta

from free_export import EXPECTED_CSV, TOKEN, https_send

KIND = "run-timing-v1"
TERMINAL = ("succeeded", "failed", "timed_out", "cancelled")


def require(condition):
    if not condition:
        raise ValueError("Unexpected receipt")


def number(value):
    require(type(value) is int and 0 <= value < 2**63)
    return value


def optional_number(value):
    return None if value is None else number(value)


def timestamp(value):
    dt = datetime.fromisoformat(value)
    require(dt.utcoffset() is not None)
    return dt


def read_run(project_id, run_id, key):
    """Two fixed-origin reads. Discard all identifiers, output, logs and filenames."""
    require(re.fullmatch(r"prj_[a-f0-9]{32}", project_id))
    require(re.fullmatch(r"run_[a-f0-9]{32}", run_id) and TOKEN.fullmatch(key))

    def get(path):
        limit = 2 * 1024 * 1024
        status, data = https_send("GET", path, {"Authorization": "Bearer " + key}, None, limit)
        require(status == 200 and len(data) <= limit)
        return json.loads(data.decode("utf-8"))

    me = get("/v1/me")
    require(me["projectId"] == project_id and me["scopes"] == ["read"])
    run = get("/v1/runs/" + run_id)
    require(run["id"] == run_id and run["status"] in TERMINAL and run["finishedAt"])
    duration = timestamp(run["finishedAt"]) - timestamp(run["createdAt"])
    require(duration >= timedelta(0) and isinstance(run["attempts"], list))
    # Round up so a fractional millisecond cannot turn a miss into a hit.
    elapsed = -(-duration // timedelta(milliseconds=1))
    usage = run["usage"]
    settled = usage["settledAt"] is not None
    if settled:
        timestamp(usage["settledAt"])
    return {
        "kind": KIND,
        "status": run["status"],
        "attemptCount": len(run["attempts"]),
        "elapsedMs": elapsed,
        "queueMs": optional_number(run["queueMs"]),
        "executionMs": optional_number(run["executionMs"]),
        "usedSeconds": optional_number(usage["usedSeconds"]) if settled else None,
        "costMicroUsd": number(run["costMicroUsd"]) if settled else None,
    }


def describe(receipt, deadline_seconds):
    """Describe either a free_export.py receipt or a completed project run."""
    require(isinstance(receipt, dict))
    elapsed = number(receipt["elapsedMs"])
    deadline = number(deadline_seconds)
    require(deadline > 0)
    within = elapsed <= deadline * 1000
    if receipt.get("kind") == KIND:
        status = receipt["status"]
        require(status in TERMINAL)
        count = number(receipt["attemptCount"])
        title = f"Service completion · {status} · {count} attempt{'s' if count != 1 else ''}"
        cost, used = receipt["costMicroUsd"], receipt["usedSeconds"]
        if cost is None:
            require(used is None)
            billing = "Settlement pending. Final credit unknown."
        else:
            credit = number(cost)
            billing = f"Credit used ${credit // 1000000}.{credit % 1000000:06d}"
            if used is not None:
                billing += f" · {number(used)} seconds used"
        if status != "succeeded":
            assessment = "No successful result."
        elif within:
            assessment = "Completed within target. Delivery time unknown."
        else:
            assessment = "Completion alone exceeded target."
    else:
        require(number(receipt["anonymousStatus"]) in (401, 403, 404, 410))
        require(receipt["attempts"] == [42, 0])
        require(all(type(n) is int for n in receipt["attempts"]))
        checks = ("tokenRevoked", "deletionRequested", "replayMatched")
        require(all(receipt[k] is True for k in checks))
        require(number(receipt["rows"]) == 200 and number(receipt["writes"]) == 1)
        require(number(receipt["bytes"]) == len(EXPECTED_CSV))
        require(number(receipt["costMicroUsd"]) == 0)
        require(receipt["sha256"] == hashlib.sha256(EXPECTED_CSV).hexdigest())
        title = "Through verified download · 200 rows · 2 attempts · 1 write"
        billing = "Free sample · $0"
        assessment = "Within target." if within else "Verified export exceeded target."

    def measured(field):
        value = receipt.get(field)
        return "unavailable" if value is None else f"{number(value):,} ms"

    return "\n".join([
        title,
        f"{elapsed:,} ms observed · {deadline} s target · {assessment}",
        f"Until first scheduling · {measured('queueMs')}",
        f"Measured execution across attempts · {measured('executionMs')}",
        billing,
    ])


def main(args):
    if args != ["--read"]:
        print("Offline by default. Use --read in a private terminal for one completed run.")
        return 0 if args in ([], ["--help"]) else 2
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            project = getpass.getpass("Expected project ID (hidden): ")
            run = getpass.getpass("Run ID (hidden): ")
            key = getpass.getpass("Read-only project key (hidden): ")
        print(json.dumps(read_run(project, run, key)))
        return 0
    except (Exception, KeyboardInterrupt):
        print("Read incomplete. Check the project, read-only scope and completed run ID.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
