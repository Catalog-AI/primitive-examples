"""Call the local Node invoice demo using a generated OpenAPI client."""

import argparse
from pathlib import Path

import httpx2

from invoice_client import Client
from invoice_client.api.default import get_invoice, submit_invoice
from invoice_client.models import InvoiceRequest

REFERENCE = "max-batch"
STATUS_PATH = f"/invoices/{REFERENCE}"
CENTS = [100_000_000] * 1_000


def expect(reply, code, expected):
    actual = reply.parsed.to_dict() if reply.parsed is not None else None
    if reply.status_code != code or actual != expected:
        raise SystemExit(f"Expected {code} {expected}, got {reply.status_code} {actual}.")
    if code == 200 and any(type(n) is not int for n in actual["result"].values()):
        raise SystemExit("The invoice count and total must be integers.")
    print(int(reply.status_code), actual)


def post(client, amounts):
    invoice = InvoiceRequest.from_dict({"id": REFERENCE, "cents": amounts})
    return submit_invoice.sync_detailed(client=client, body=invoice)


def submit(client):
    reply = post(client, CENTS)
    if reply.status_code == 409:
        raise SystemExit("409 conflict. Stop. This ID belongs to another input or job version.")
    if reply.status_code == 503:
        raise SystemExit("503 save unknown. Wait, then repeat submit with the same invoice.")
    expect(reply, 202, {"statusUrl": STATUS_PATH})
    if reply.headers.get("Location") != STATUS_PATH:
        raise SystemExit("Missing or inconsistent Location. Stop before polling.")


def check(client):
    reply = get_invoice.sync_detailed(REFERENCE, client=client)
    if reply.status_code == 503:
        raise SystemExit("503 unknown. Check your original confirmation before retrying GET.")
    if reply.status_code == 202:
        expect(reply, 202, {"status": "pending"})
        return False
    expect(
        reply,
        200,
        {"status": "succeeded", "result": {"count": len(CENTS), "total": sum(CENTS)}},
    )
    return True


def verify(client):
    if not check(client):
        raise SystemExit("Run the worker before verifying the replay.")
    submit(client)  # The same input still gets 202 even after completion.
    expect(post(client, [0, *CENTS[1:]]), 409, {"error": "id_conflict"})
    if not check(client):
        raise SystemExit("Replay lost the saved result.")
    missing = get_invoice.sync_detailed("never-submitted", client=client)
    expect(missing, 503, {"status": "unknown"})


def main():
    actions = {"submit": submit, "check": check, "verify": verify}
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("socket", type=Path)
    parser.add_argument("action", choices=actions)
    args = parser.parse_args()
    if not args.socket.is_socket():
        parser.error("Use the private socket path printed by server.mjs.")
    transport = httpx2.HTTPTransport(uds=str(args.socket))
    with Client(
        base_url="http://localhost",
        timeout=httpx2.Timeout(10),
        httpx_args={"transport": transport, "trust_env": False},
    ) as client:
        actions[args.action](client)


if __name__ == "__main__":
    main()
