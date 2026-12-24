"""Export a pair of reviewed payments after the local worker has finished."""

import argparse
import csv
import hashlib
import io
import json
import sqlite3
from pathlib import Path

from first_worker.app_jobs.jobs import Conflict, Jobs, encode

OWNER = 1  # A single synthetic shop
PAYMENTS = {
    "A": {"payment": 125, "invoices": [50, 75, 100]},
    "B": {"payment": 80, "invoices": [50, 50]},
}


def receipts(jobs):
    for ref, batch in PAYMENTS.items():
        receipt = jobs.read(OWNER, ref)
        if receipt is None:
            raise SystemExit(f"{ref}: missing receipt. Check the original queue.")
        expected = hashlib.sha256(encode(batch).encode()).hexdigest()
        if receipt["revision"] != jobs.revision or receipt["inputSha256"] != expected:
            raise SystemExit(f"{ref}: different calculation or inputs. Use the original files.")
        yield ref, batch, receipt


def table(name, fields, rows, **keys):
    stream = io.StringIO(newline="")
    writer = csv.writer(stream, lineterminator="\n")
    writer.writerow(field["name"] for field in fields)
    writer.writerows(rows)
    data = stream.getvalue().encode("utf-8")
    return {
        "name": name,
        "path": f"{name}.csv",
        "format": "csv",
        "bytes": len(data),
        "hash": "sha256:" + hashlib.sha256(data).hexdigest(),
        "schema": {"fields": fields, **keys},
    }, data


def export(jobs, folder):
    payments, candidates = [], []
    for ref, batch, receipt in receipts(jobs):
        if receipt["state"] != "succeeded":
            raise SystemExit(f"{ref}: still pending. No report written.")
        result = receipt.get("result")
        if type(result) is not dict or set(result) != {"minimumInvoices"}:
            raise SystemExit(f"{ref}: unexpected saved answer.")
        count = result["minimumInvoices"]
        if count is not None and (type(count) is not int or not 1 <= count <= len(batch["invoices"])):
            raise SystemExit(f"{ref}: unexpected invoice count.")
        payments.append((ref, batch["payment"], count))
        for position, amount in enumerate(batch["invoices"], 1):
            candidates.append((ref, position, amount))

    reference = {"name": "payment_ref", "type": "string"}
    payment, totals = table(
        "payments",
        [reference, {"name": "payment_cents", "type": "integer"},
         {"name": "minimum_invoices", "type": "integer"}],
        payments,
        primaryKey=["payment_ref"],
    )
    candidate, amounts = table(
        "candidates",
        [reference, {"name": "position", "type": "integer"},
         {"name": "invoice_cents", "type": "integer"}],
        candidates,
        primaryKey=["payment_ref", "position"],
        foreignKeys=[{
            "fields": ["payment_ref"],
            "reference": {"resource": "payments", "fields": ["payment_ref"]},
        }],
    )
    descriptor = {"resources": [payment, candidate]}
    files = {
        payment["path"]: totals,
        candidate["path"]: amounts,
        "datapackage.json": (json.dumps(descriptor, indent=2) + "\n").encode(),
    }
    # Never replace a previous export. Write the descriptor last.
    try:
        folder.mkdir(mode=0o700)
    except FileExistsError:
        if (
            not folder.is_symlink() and folder.is_dir()
            and {p.name for p in folder.iterdir()} == files.keys()
            and all(
                not (folder / name).is_symlink()
                and (folder / name).is_file()
                and (folder / name).read_bytes() == data
                for name, data in files.items()
            )
        ):
            print("Existing report matches the saved results.")
            return
        raise SystemExit("Keep the existing files. Choose a fresh report folder.") from None
    for name, data in files.items():
        with (folder / name).open("xb") as stream:
            stream.write(data)
    print("Created payments.csv, candidates.csv and datapackage.json.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["approve-demo", "check", "export"])
    parser.add_argument("database")
    parser.add_argument("folder", nargs="?", type=Path)
    args = parser.parse_args()
    if (args.action == "export") != (args.folder is not None):
        parser.error("Only export needs a destination folder.")
    if not Path(args.database).is_absolute():
        parser.error("Use the original absolute queue path.")
    jobs = Jobs(args.database)
    if args.action == "export":
        export(jobs, args.folder)
        return
    if args.action == "approve-demo":
        for ref, batch in PAYMENTS.items():
            jobs.submit(OWNER, ref, batch)
    for ref, _, receipt in receipts(jobs):
        print(ref, receipt["state"])


if __name__ == "__main__":
    try:
        main()
    except Conflict:
        raise SystemExit("Check the approved inputs and original calculation.") from None
    except sqlite3.Error:
        raise SystemExit("Check the original queue and receipts before proceeding.") from None
