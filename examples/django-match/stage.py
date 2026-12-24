"""Stage a local comparison for a completed synthetic Django invoice task."""

import argparse
import json
import sqlite3
import sys
from hashlib import sha256
from pathlib import Path

import django
from django.conf import settings
from django.tasks import TaskResultStatus
from django.tasks.exceptions import TaskException


def encode(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def saved_match(queue):
    if not queue.is_absolute():
        raise SystemExit("Use the original absolute queue path.")
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))
    settings.configure(TASKS={"invoices": {
        "BACKEND": "django_invoice.backend.InvoiceBackend",
        "OPTIONS": {"DATABASE": queue, "APPROVE_DEMO": False},
    }})
    django.setup()
    from django_invoice.tasks import match

    # The backend checks the saved batch and Python revision before returning.
    receipt = match.get_result("march-close")
    if receipt.status != TaskResultStatus.SUCCESSFUL:
        raise SystemExit("Finish the original local request first.")
    sample, answer = encode(receipt.args[0]), encode(receipt.return_value)
    if sample != b'{"invoices":[50,75],"payment":125}' or answer != b'{"minimumInvoices":2}':
        raise SystemExit("Unexpected saved result. Check the original queue.")
    return sample, answer


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("queue", type=Path)
    parser.add_argument("stage", type=Path)
    args = parser.parse_args()
    try:
        sample, answer = saved_match(args.queue)
    except (OSError, sqlite3.Error, TaskException, ValueError, RuntimeError):
        raise SystemExit("Cannot verify march-close. Check the original queue and code.") from None

    proof = {"name": "payment-match", "inputSha256": sha256(sample).hexdigest(),
             "resultSha256": sha256(answer).hexdigest()}
    try:
        args.stage.mkdir(mode=0o700)
        (args.stage / "jobs").mkdir()
        for filename, field in [
            ("calculation.ts", "sourceSha256"),
            ("payment-match.ts", "entrySha256"),
            ("payment-match.json", "manifestSha256"),
        ]:
            code = (Path(__file__).parent / "jobs" / filename).read_bytes()
            (args.stage / "jobs" / filename).write_bytes(code)
            proof[field] = sha256(code).hexdigest()
        (args.stage / "package.json").write_text('{"private":true,"type":"module"}\n')
        (args.stage / "input.json").write_bytes(sample)
        (args.stage / "result.json").write_bytes(answer)
        (args.stage / "comparison.json").write_text(json.dumps(proof) + "\n")
    except OSError:
        raise SystemExit("Stop. Use a fresh directory and check for a partial write.") from None
    print("Staged payment-match locally. Review the code before replay.")


if __name__ == "__main__":
    main()
