"""Only the approved invoice matches in one explicit selection, on one local queue."""

import csv
import hashlib
import io
from dataclasses import dataclass
from types import SimpleNamespace

from first_worker.app_jobs.jobs import Conflict, encode, owner_key

LIMIT = 50
HEADINGS = ("review_id", "minimum_invoices")


class Denied(Exception):
    """The staff member or selected rows are outside the export policy."""


def checked_ids(values, across):
    if across != "0" or not 1 <= len(values) <= LIMIT:
        raise Denied
    if any(not (v.isascii() and v.isdigit() and len(v) <= 19 and v[0] != "0")
           for v in values):
        raise Denied
    ids = sorted(map(int, values))
    if len(set(ids)) != len(ids) or ids[-1] >= 2**63:
        raise Denied
    return ids


def allowed(staff):
    return staff.is_active and staff.is_staff and all(
        staff.has_perm("billing." + code)
        for code in ("view_invoicereview", "change_invoicereview", "export_matchcsv")
    )


@dataclass(frozen=True)
class Match:
    pk: int
    reference: str
    digest: str
    count: int


@dataclass(frozen=True)
class Selection:
    key: str
    owner: object
    revision: str
    matches: tuple[Match, ...]


def select(staff, ids, rows, revision):
    """Bind the authorized rows in PK order to the reviewer, owner and inputs."""
    if not allowed(staff) or not 1 <= len(ids) <= LIMIT:
        raise Denied
    if any(type(pk) is not int or not 0 < pk < 2**63 for pk in ids):
        raise Denied
    if ids != sorted(set(ids)) or [row.pk for row in rows] != ids:
        raise Denied
    owner = rows[0].owner_id
    if any(row.owner_id != owner or not row.owner.is_active
           or row.approved_by_id != staff.pk for row in rows):
        raise Denied
    if len({row.reference for row in rows}) != len(rows):
        raise Denied
    matches = tuple(Match(
        row.pk, row.reference, hashlib.sha256(encode(row.batch).encode()).hexdigest(),
        len(row.batch["invoices"]),
    ) for row in rows)
    fingerprint = encode({
        "format": "invoice-counts-v1", "reviewer": owner_key(staff.pk),
        "owner": owner_key(owner), "revision": revision,
        "selection": [[m.pk, m.reference, m.digest] for m in matches],
    })
    return Selection(hashlib.sha256(fingerprint.encode()).hexdigest(), owner, revision, matches)


def read_matches(queue, selection):
    """Check every receipt before advancing any job. Never create a missing one."""
    pending, ready = [], []
    for match in selection.matches:
        saved = queue.read(selection.owner, match.reference)
        if not saved or (
            saved["revision"] != selection.revision or saved["inputSha256"] != match.digest
        ):
            raise Conflict
        if saved["state"] == "pending":
            pending.append(match.reference)
            continue
        result = saved.get("result")
        if (saved["state"] != "succeeded" or type(result) is not dict
                or result.keys() != {"minimumInvoices"}):
            raise Conflict
        count = result["minimumInvoices"]
        if count is not None and not (type(count) is int and 1 <= count <= match.count):
            raise Conflict
        ready.append(SimpleNamespace(review_id=match.pk, minimum_invoices=count))
    return pending, ready


def finish_selected(queue, key, reload_selection):
    """Run with one operator. Recheck the approved scope before each pickup."""
    def current():
        selection = reload_selection()
        if selection.key != key:
            raise Conflict
        return selection

    waiting, _ = read_matches(queue, current())
    for reference in waiting:
        selection = current()
        queue.work_request(selection.owner, reference)
    waiting, rows = read_matches(queue, current())
    if waiting:
        raise Conflict
    return rows


def verify_csv(body, rows):
    """A saved file must still match every row, in order, with no extra fields."""
    expected = [list(HEADINGS)] + [
        [str(row.review_id), "" if row.minimum_invoices is None else str(row.minimum_invoices)]
        for row in rows
    ]
    if type(body) is not str or len(body) > 4096:
        raise Conflict
    try:
        if list(csv.reader(io.StringIO(body, newline=""), strict=True)) != expected:
            raise Conflict
    except csv.Error:
        raise Conflict from None
    return body
