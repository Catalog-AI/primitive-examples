"""Call the local Node invoice demo using a generated OpenAPI client."""

import argparse
import json
from pathlib import Path

import httpx2

from invoice_client import Client
from invoice_client.api.default import get_invoice, submit_invoice
from invoice_client.errors import UnexpectedStatus
from invoice_client.models import InvoiceRequest

REFERENCE = "max-batch"
STATUS_PATH = f"/invoices/{REFERENCE}"
CENTS = [100_000_000] * 1_000


def unexpected(status):
    if status == 404:
        raise SystemExit("404 unavailable. Check the route and server version. Do not resubmit.")
    raise SystemExit(f"Unexpected HTTP {status}. Stop and check the original request.")


def request(operation, client, **params):
    """One generated call. A lost reply must never start a retry."""
    try:
        reply = operation.sync_detailed(client=client, **params)
        if reply.parsed is None:
            unexpected(reply.status_code)
        # Generated models can discard extra fields, including a result on confirm.
        if json.loads(reply.content) != reply.parsed.to_dict():
            raise ValueError
    except UnexpectedStatus as exc:
        unexpected(exc.status_code)
    except httpx2.RequestError:
        if operation is submit_invoice:
            raise SystemExit("Save unknown. Use confirm. Do not resubmit.") from None
        if operation is get_invoice:
            raise SystemExit("Read failed. Retry check only.") from None
        raise SystemExit("Confirmation failed. Retry confirm only.") from None
    except (KeyError, TypeError, ValueError):
        raise SystemExit("Invalid reply. Stop and check the contract. Do not resubmit.") from None
    if reply.status_code == 401:
        raise SystemExit("401 unauthenticated. Verify the original account before continuing.")
    return reply


def expect(reply, code, expected):
    actual = reply.parsed.to_dict()
    if reply.status_code != code or actual != expected:
        raise SystemExit(f"Expected {code} {expected}, got {reply.status_code} {actual}.")
    if code == 200 and any(type(n) is not int for n in actual["result"].values()):
        raise SystemExit("The invoice count and total must be integers.")
    print(int(reply.status_code), actual)


def invoice_request(amounts):
    return InvoiceRequest.from_dict({"id": REFERENCE, "cents": amounts})


def post(client, amounts):
    return request(submit_invoice, client, body=invoice_request(amounts))


def submit(client):
    reply = post(client, CENTS)
    if reply.status_code == 409:
        raise SystemExit("409 conflict. Stop. This ID belongs to another input or job version.")
    if reply.status_code == 503:
        raise SystemExit("503 save unknown. Wait, then use confirm. Do not resubmit.")
    if reply.status_code == 202 and reply.headers.get("Location") != STATUS_PATH:
        raise SystemExit("Missing or inconsistent Location. Stop before polling.")
    expect(reply, 202, {"statusUrl": STATUS_PATH})


def confirm(client):
    # Keep the original commands usable with an older generated package.
    try:
        from invoice_client.api.default import confirm_invoice
    except ImportError:
        raise SystemExit("Confirmation unavailable. Regenerate the client. Do not resubmit.") from None

    reply = request(confirm_invoice, client, body=invoice_request(CENTS))
    if reply.status_code == 409:
        raise SystemExit("409 conflict. Stop. This ID belongs to another input or job version.")
    if reply.status_code == 503:
        raise SystemExit("503 status unknown. Wait, then retry confirm only.")
    if reply.status_code != 200:
        raise SystemExit(f"Unconfirmed (HTTP {reply.status_code}). Stop before polling.")

    body = reply.parsed.to_dict()
    if (body.get("status") not in ("pending", "succeeded")
            or body != {"statusUrl": STATUS_PATH, "status": body["status"]}
            or reply.headers.get("Location") != STATUS_PATH):
        raise SystemExit("Inconsistent confirmation. Stop before polling.")
    print(200, body)


def check(client):
    reply = request(get_invoice, client, id=REFERENCE)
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
    missing = request(get_invoice, client, id="never-submitted")
    expect(missing, 503, {"status": "unknown"})


def main():
    actions = {"submit": submit, "confirm": confirm, "check": check, "verify": verify}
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
        raise_on_unexpected_status=True,
        httpx_args={"transport": transport, "trust_env": False},
    ) as client:
        actions[args.action](client)


if __name__ == "__main__":
    main()
