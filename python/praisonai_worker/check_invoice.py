"""Check one approved invoice run. Synthetic data, local SQLite, no model or HTTP.

From python/, run each action as its own process with the same private path.
    python -B -m praisonai_worker.check_invoice <action> /absolute/private/path.sqlite
Run init, approve-submit, check, work and check. Then check-changed must fail.
"""

import argparse
import hashlib
import json

from first_worker.app_jobs.jobs import Jobs, encode
from primitive_praisonai import PrimitiveRunTool

OWNER = 1  # Synthetic. A real app takes this from its authenticated session.
REQUEST_ID = "invoice-demo-1"
APPROVED = {"payment": 125, "invoices": [50, 75]}
CHANGED = {"payment": 125, "invoices": [50, 50, 25]}
FAILURES = {
    "init": "Queue not created. Use a new absolute path in an existing private directory.",
    "approve-submit": "Submission not confirmed. Run check before doing anything else.",
    "check": "Check the original request, amounts and queue. Status unknown.",
    "work": "Work not confirmed. Run check before any retry.",
    "check-changed": "No confirmed status for the changed amounts. Nothing was submitted.",
}


def status_reader(jobs, approved):
    """Bind the trusted owner, queue and approval. The caller supplies nothing."""
    input_sha256 = hashlib.sha256(encode(approved).encode()).hexdigest()
    expected = (REQUEST_ID, jobs.revision, input_sha256)

    def read_status():
        receipt = jobs.read(OWNER, REQUEST_ID)
        if receipt is None or expected != (
            receipt["id"], receipt["revision"], receipt["inputSha256"]
        ):
            raise ValueError("Unknown or mismatched request.")
        if receipt["state"] == "pending":
            return {"status": "pending"}
        count = receipt["result"]["minimumInvoices"]
        if receipt["state"] != "succeeded" or type(count) is not int:
            raise ValueError("Unexpected saved result.")
        return {"status": "succeeded", "output": {"minimumInvoices": count}}

    return read_status


def run(action, database):
    jobs = Jobs(database)
    if action == "init":
        jobs.init()
        return "Created the queue. Run approve-submit."
    if action == "approve-submit":
        jobs.submit(OWNER, REQUEST_ID, APPROVED)  # Discard the reply, as if it was lost.
        return "Discarded the submission reply. Run check."
    read_status = status_reader(jobs, CHANGED if action == "check-changed" else APPROVED)
    if action == "work":
        if read_status()["status"] != "pending":
            return "Already finished. Run check."
        if not jobs.work_request(OWNER, REQUEST_ID):
            raise RuntimeError("Request is no longer pending.")
        return "Saved the result. Run check."
    tool = PrimitiveRunTool.for_local(read_status, result_fields=("minimumInvoices",))
    return json.dumps(tool.run())


def main():
    parser = argparse.ArgumentParser(description="Check one approved synthetic invoice run.")
    parser.add_argument("action", choices=FAILURES)
    parser.add_argument("database", help="absolute private SQLite path")
    args = parser.parse_args()
    try:
        print(run(args.action, args.database))
    except Exception:  # Do not expose paths, stored data or database errors.
        raise SystemExit(FAILURES[args.action]) from None


if __name__ == "__main__":
    main()
