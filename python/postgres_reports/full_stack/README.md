# One report worker for the Full Stack FastAPI Template

A signed-in user asks which invoices could explain a payment. Save the
approved amounts in the template’s PostgreSQL database before returning
202. A Python process on another machine can finish the report while
the API is down. The user can return to the same URL after a restart.

Use this when you already have Postgres and sign-in. For one persistent
disk, see the [SQLite version](../../first_worker/full-stack-fastapi.md).
Choose one router. Both use `/reports/{key}`, but this one takes its
inputs exclusively from a server-side approval. The POST has no body.

**Tried SQLite already?** [Check existing receipts](#before-switching-from-sqlite)
before using the sample approval below.

## Try a restart with the real template

This example targets [the template backend at 7578e890](https://github.com/fastapi/full-stack-fastapi-template/tree/7578e890e346fad139e34ce8900fd6b72ef7ccb1/backend)
and its synced Python 3.14 environment. Use a clean copy of that backend
and a separate checkout of these examples. Review [check.py](check.py)
and [the adapter](adapter.py). The template already includes Psycopg 3.

Set `TEST_REPORT_DSN` privately to a **disposable PostgreSQL database**
where the test role can create schemas. Use a plain Psycopg connection
string. From the template’s `backend/`, set `examples` to the absolute
path of this examples checkout. Leave the app source unchanged.

```sh
uv run --offline --no-sync python -IB "$examples/python/postgres_reports/full_stack/check.py"
```

The check creates and removes one randomly named schema. Three fresh app
processes use synthetic settings, two UUID users, local test tokens and
the template’s real [CurrentUser](https://github.com/fastapi/full-stack-fastapi-template/blob/7578e890e346fad139e34ce8900fd6b72ef7ccb1/backend/app/api/deps.py#L30-L49).
Only the database dependency is overridden. Requests run in memory.
The check mounts the router before loading the app, away from the template’s
`../.env`. It starts the [same worker](../worker.py) in a separate process.

- Without approval the POST returns 403. An operator grants one batch and
  the API commits it, returns 202 and exits.
- The operator revokes the grant. Another POST gets 403. A fresh app still
  finds the pending receipt and another user gets 404.
- The worker saves the answer. The owner reads `{"minimumInvoices":2}`.
  Disabling the owner’s account blocks both routes, even with the earlier
  bearer token.

## Before switching from SQLite

Both demos submit the same 125-cent payment to `/api/v1/reports/march`.
Each database can accept it once. Even identical receipts can represent
two jobs. A Postgres 404 says nothing about SQLite.

Pause POSTs from the [dashboard](../../first_worker/full-stack-client.md)
and any retrying clients. Let in-flight requests settle. For each attempted
job, GET its URL as the original owner from the API still using the
original `REPORT_DB` file. If both deployments could have accepted the
job, check each separately. Match `id`, `revision` and `inputSha256` to
the approval.

| What you find | Next step |
| --- | --- |
| First install, no previous attempt | Set up Postgres and approve the new request once. |
| Receipts in both stores | Preserve both. Reconcile them before running more work. |
| Any possible POST without a matching receipt | Stop. Verify the original release, store and owner UUID. Never resubmit or reapprove to recover. |
| One matching `pending` receipt | Finish it where it was saved, with the original [SQLite worker and file](../../first_worker/app_jobs/README.md#recover-work-left-by-an-upgrade) or [Postgres worker](../README.md#submit-once-and-check-the-result). GET the same URL again. |
| One matching `succeeded` receipt | Use the saved result. |

Keep old links on the authenticated SQLite API while users need them.
Run old API instances with `REPORT_APPROVED_OWNER` unset to block further
POSTs there. Use a separate address for new Postgres reports if needed.
Never copy grants or assign a fresh key to old work.

## Mount it in a development copy

Use the same reviewed examples checkout in the API and worker environments.
Make its `python/` directory importable in both. The SQLite starter wheel
alone omits this Postgres integration. Keep the template’s existing sign-in,
request limits and authorization controls.

After applying the template’s migrations, review [schema.sql](../schema.sql)
and [approvals.sql](approvals.sql). Apply them once, in that order, through
your development database migration process. Use the template’s existing
schema and `"user"` table. Skip the first migration if you already installed
this exact worker schema. Only trusted operators should create or revoke
grants. The API needs permission to read and lock the account and approval
rows and insert and read reports. The worker needs to read and update reports.

Inside the existing development block in [app/api/main.py](https://github.com/fastapi/full-stack-fastapi-template/blob/7578e890e346fad139e34ce8900fd6b72ef7ccb1/backend/app/api/main.py),
after the private router, add the import and the call to `mount_reports`.

```python
if settings.FASTAPI_ENV == "development":
    api_router.include_router(private.router)

    from postgres_reports.full_stack.adapter import mount_reports

    mount_reports(api_router, str(settings.DATABASE_URL))
```

The adapter adds a `reports` tag for the template’s operation IDs.
[app/main.py](https://github.com/fastapi/full-stack-fastapi-template/blob/7578e890e346fad139e34ce8900fd6b72ef7ccb1/backend/app/main.py)
supplies `/api/v1` once and mounts the API before the frontend. From
`backend/` in Bash or Zsh, use your configured development settings.

```sh
PYTHONPATH="$examples/python" uv run --offline --no-sync fastapi dev app/main.py
```

## Approve a payment and check the result

Use a disposable signed-in user. Confirm their UUID from
[`GET /api/v1/users/me`](https://github.com/fastapi/full-stack-fastapi-template/blob/7578e890e346fad139e34ce8900fd6b72ef7ccb1/backend/app/api/routes/users.py#L124-L126).
Review [the calculation](../../first_worker/app_jobs/calculation.py) and
its SHA-256 before approving anything. The SQL below authorizes only
`march` for that UUID, the reviewed revision and these amounts in cents.

In an operator’s `psql` session on the same development database, run
this only after explicit approval. Expect one inserted row. Keep the
original ID and grant if you lose the reply.

```sql
\prompt 'Approved user UUID? ' owner
INSERT INTO invoice_report_approvals (owner_id, request_id, revision, batch)
SELECT id, 'march',
       'c30f883cd0d825adebbfa73f635be3e89ac3d5fa3bfb42c727e70d6f8bd30407',
       '{"invoices":[50,75],"payment":125}'::jsonb
FROM "user" WHERE id = :'owner'::uuid AND is_active;
```

1. As that signed-in user, POST `/api/v1/reports/march` with no body.
   Expect 202. The API locks the grant and account through commit.
2. If you lose the reply, GET the same URL with the same account. Match
   the ID, revision and [input digest](../README.md#submit-once-and-check-the-result).
   Stop on a missing or mismatched receipt. Never approve a replacement
   to check whether a request saved.
3. From `backend/` in a second terminal, set `examples` again and supply
   `REPORT_DSN` privately to the worker. Use the same database and schema
   with a native `postgresql://` URL. The `+psycopg` suffix belongs only
   to SQLAlchemy. Run once per pending report.

   ```sh
   PYTHONPATH="$examples/python" uv run --offline --no-sync python -B -m postgres_reports.worker
   ```

4. GET the original URL. With that one report pending before pickup,
   expect `succeeded` and two invoices. The worker can claim eligible
   reports across all owners.

To revoke the grant in the same operator session, run the following.

```sql
UPDATE invoice_report_approvals SET revoked_at = current_timestamp
WHERE owner_id = :'owner'::uuid AND request_id = 'march' AND revoked_at IS NULL;
```

Revoking a grant blocks further POSTs. Accepted work can still finish and
an active owner can still read it. Never reuse user UUIDs. Retire stored
reports under your app’s retention policy. This example has no scheduler
or automatic cleanup. Keep the calculation [short and repeatable](../README.md#when-to-use-this-lock).
