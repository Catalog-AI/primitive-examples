# Add a FastAPI report worker with PostgreSQL

Your app already has sign-in and Postgres. An operator approves a payment.
Which invoices could explain it? Save the approved numbers before returning
HTTP 202. A separate Python process can pick them up after a deploy, even
on another machine. The result stays in the app database.

This is the [same invoice calculation](../first_worker/app_jobs/calculation.py)
as the [one-machine worker](../first_worker/app_jobs/README.md). Use it when
the API and worker share Postgres instead of a disk. Keep quick work in the
request. Keep an existing worker if it meets the deadline.

**Using the Full Stack FastAPI Template?** [Keep its UUID accounts and
Postgres database](full_stack/README.md). The example checks access again
after the operator revokes a grant and after the owner’s account is disabled.

## Try it with two workers

Use a checkout of this repository and Python 3.11+. This example imports
`first_worker.app_jobs` from the checkout. It needs no Redis, broker, hosted
account or web server.

Choose a **disposable PostgreSQL database**. Set `TEST_REPORT_DSN` privately
to its Psycopg connection string. The test role needs permission to create
schemas and temporary tables. Each test creates a randomly named schema
and drops it on cleanup. The tests skip if the variable is missing.

From the repository root, review the [tests](test_reports.py) and run the
following in Bash or Zsh. The first run may download packages.

```sh
cd python &&
  uv run --isolated --no-project --with fastapi==0.168.3 --with httpx==0.29.0 \
    --with 'psycopg[binary]==3.3.11' \
    python -EB -m unittest -v postgres_reports.test_reports
```

Expect four passing tests. They call FastAPI in memory with simulated users.

- Two POSTs reach the insert together. Both get the same pending receipt.
  One row exists. A worker process finishes it. A fresh API process reads
  the answer after the grant is removed.
- Two owners both use `march`. While one worker holds the first row lock,
  a second process takes the other owner's report. An injected exception
  rolls back the first worker. Another process can finish that job.
- A deferred constraint fails at commit. The connection closes, the receipt
  is absent and a subsequent valid request succeeds.
- An invalid owner, a changed batch and a stale approval are rejected.

## Mount the routes

Review [schema.sql](schema.sql) and add it once through your app's normal
migration process. It creates one table and an index for pending work.
Use the same database and trusted schema for the app and worker. Keep
the existing sign-in, authorization, CSRF checks and request limits.

Install `psycopg[binary]==3.3.11` alongside FastAPI in both processes. Use the same immutable
checkout in both. From `python/`, the app wiring looks like this.

```python
import os

from first_worker.app_jobs.jobs import owner_key
from postgres_reports.routes import reports


def approved_batch(db, owner, key):
    return db.execute("""
        SELECT revision, batch FROM approved_payments
        WHERE owner_key = %s AND request_id = %s FOR SHARE
    """, (owner_key(owner), key)).fetchone()


app.include_router(
    reports(os.environ["REPORT_DSN"], current_owner, approved_batch),
    prefix="/api",
)
```

Supply `app` and `current_owner` from your existing FastAPI app.
`current_owner` checks access on **every** request and returns a stable
positive signed 64-bit integer or a `uuid.UUID`. Never reuse owner IDs.
`owner_key` keeps `1` and `UUID(int=1)` distinct.

Adapt the query to your own approval records. Here `approved_payments` is
an **app table** containing only explicit approvals, unique by owner and key.
Each approval binds a reviewed calculation revision to the ordered batch.
The revision is `REVISION` from `first_worker.app_jobs.jobs`, the SHA-256 of
the approved `calculation.py` bytes. Store it at approval time. Keep the
original release to finish older jobs.

Return `None` without approval. Otherwise return the saved revision and
batch (a JSONB object). Use the supplied connection and leave commit and
rollback to the router. The shared row lock prevents a concurrent change
to the approval until the report insert commits. The worker can finish
accepted work after approval is removed. Removing access to the report
itself is a separate decision for `current_owner`.

## Submit once and check the result

1. Record a stable request ID before the POST. For `march` the test approves
   `{"invoices":[6000,2500,9000,6000,3500],"payment":12000}` in cents.
   POST `/api/reports/march` with the signed-in session and no body.
   The app reads the values from Postgres. Expect 202 and `state: pending`.
2. If the reply gets lost, GET the same path as the same owner. Compare
   `id`, `revision` and `inputSha256` with the original approval. The input
   hash is `hashlib.sha256(encode(batch).encode()).hexdigest()` with `encode`
   from `first_worker.app_jobs.jobs`. Investigate a missing or mismatched
   receipt. Avoid another POST or fresh approval to recover a reply.
3. From `python/` in the worker environment, with `REPORT_DSN` set privately
   to that same database, run `python -EB -m postgres_reports.worker`.
   This processes at most one eligible report across all owners.
4. GET the original path. Expect `state: succeeded` and
   `"result":{"minimumInvoices":2}`. The two 6000-cent invoices are distinct.

The same still-approved POST returns 202 while pending and 200 when complete.
Reusing the key for different approved data returns 409. Without an approval
POST returns 403. GET returns 404 for an owner without their own receipt.

## When to use this lock

`FOR UPDATE SKIP LOCKED` lets another worker take a different row. The lock
lasts through the calculation and result write. The invoice search is pure
and bounded to 100 invoices and a payment of at most 250,000 cents.
A crash before commit releases the lock when Postgres detects the lost
connection. A later worker can repeat the calculation. Keep payments,
email, network calls and other side effects out of it.

An idle worker exits. Rows may still be locked or waiting for an older
release. A failing calculation stays pending and can block later work.
Check the saved receipt and worker logs before retrying. Provide scheduling,
timeouts, retention and monitoring in your app. For slow jobs, use a worker
with a renewable lease so it can release the transaction during work.

If you need compute while the worker host is offline, [compare the same
sample in TypeScript](../../examples/fastapi-match/README.md). That separate
example uses its own SQLite queue and can preview a Primitive run. Only
the TypeScript calculation can run there. This Postgres worker runs Python
on your own machine and sends nothing to Primitive.
