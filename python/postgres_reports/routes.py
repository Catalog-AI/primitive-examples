"""Save a report from an approved payment in the app's existing database."""

import hashlib
import json

from fastapi import APIRouter, Depends, HTTPException, Response

from first_worker.app_jobs.jobs import REVISION, encode, owner_key
from first_worker.app_jobs.routes import Batch, Key, Pending, Succeeded

from .db import transaction

NO_STORE = {"Cache-Control": "no-store"}


def _read(db, identity, key):
    return db.execute("""
        SELECT revision, payload, result FROM invoice_reports
        WHERE owner_key = %s AND request_id = %s
    """, (identity, key)).fetchone()


def _receipt(key, row):
    revision, payload, result = row
    data = {
        "id": key,
        "revision": revision,
        "inputSha256": hashlib.sha256(payload.encode()).hexdigest(),
    }
    if result is None:
        return Pending(**data, state="pending")
    return Succeeded(**data, state="succeeded", result=json.loads(result))


def reports(database, current_owner, approved_batch):
    """The app supplies authentication and a synchronous lookup of an approved payment."""
    if not database.strip():
        raise ValueError("Choose the app database explicitly.")

    router = APIRouter()

    def owner(user=Depends(current_owner)):
        try:
            owner_key(user)
        except ValueError:
            raise HTTPException(403, headers=NO_STORE) from None
        return user

    @router.get("/reports/{key}", response_model=Pending | Succeeded)
    def read(key: Key, response: Response, user=Depends(owner)):
        with transaction(database) as db:
            saved = _read(db, owner_key(user), key)
        if saved is None:
            raise HTTPException(404, headers=NO_STORE)
        response.headers.update(NO_STORE)
        return _receipt(key, saved)

    @router.post("/reports/{key}", status_code=202, responses={
        202: {"model": Pending, "description": "Saved for the worker"},
        200: {"model": Succeeded, "description": "Previously completed"},
    })
    def submit(key: Key, response: Response, user=Depends(owner)):
        identity = owner_key(user)
        with transaction(database) as db:
            approval = approved_batch(db, user, key)
            if approval is None:
                raise HTTPException(403, headers=NO_STORE)
            revision, batch = approval
            if revision != REVISION:
                raise HTTPException(409, "Approval needs its original release.", headers=NO_STORE)
            payload = encode(Batch.model_validate(batch).model_dump())
            db.execute("""
                INSERT INTO invoice_reports (owner_key, request_id, revision, payload)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT (owner_key, request_id) DO NOTHING
            """, (identity, key, revision, payload))
            # A concurrent insert can win. This separate statement sees its committed row.
            saved = _read(db, identity, key)
            if saved is None or saved[:2] != (revision, payload):
                raise HTTPException(409, "Request ID already used.", headers=NO_STORE)

        # The transaction committed successfully before we acknowledge the request.
        receipt = _receipt(key, saved)
        response.status_code = 202 if receipt.state == "pending" else 200
        response.headers.update(NO_STORE)
        response.headers["Location"] = f"./{key}"
        return receipt

    return router
