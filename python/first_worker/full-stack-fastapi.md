# Add a report worker to the Full Stack FastAPI Template

A signed-in user asks how few invoices could explain a payment. Save the
approved request, stop the API, then run the calculation. On restart,
only the same user should see the result.

Use this for a pure calculation that can repeat after an interruption.
Keep quick work in the request and reuse an existing worker if it fits.
This optional example targets the [Full Stack FastAPI Template](https://github.com/fastapi/full-stack-fastapi-template/tree/7578e890e346fad139e34ce8900fd6b72ef7ccb1/backend)
in local development on one persistent disk. Keep the template’s own
sign-in and PostgreSQL database. SQLite holds just the job queue.

If the API and worker run on different machines, [queue the same report
in the template’s PostgreSQL database](../postgres_reports/full_stack/README.md).
That version takes its inputs from an operator-approved row. Choose one
router. Both register the same paths.

## Generate the worker

Start with the template’s [local backend](https://github.com/fastapi/full-stack-fastapi-template/blob/7578e890e346fad139e34ce8900fd6b72ef7ccb1/backend/README.md#local-development)
and its synced Python 3.14 environment. Use Bash or Zsh from `backend/`
throughout. The recovery test needs no running server, sign-in or PostgreSQL.
Review [the worker source](https://github.com/primitivesystemsdev/examples/tree/7a792edfdb6cb46215153c2c6254fbc4ffa602a6/python/first_worker)
and save the [0.0.4 wheel](https://github.com/primitivesystemsdev/examples/releases/download/python-worker-7a792edf/primitive_fastapi_forecast_demo-0.0.4-py3-none-any.whl)
in that directory. Check the digest against a trusted copy. The command
creates a new `report_jobs/` package without installing the wheel.

```sh
wheel=primitive_fastapi_forecast_demo-0.0.4-py3-none-any.whl
printf '%s  %s\n' 'e206f96f260eebabd980bd18f210cf0a29a7c01328be5a2234241b1a58fc210f' "$wheel" |
  shasum -a 256 -c - &&
  env -u PYTHONHOME PYTHONPATH="./$wheel" python3 -BPS -c 'from first_worker.scaffold import main; main()' report_jobs --app-jobs
```

## Mount the router

Append this at file scope in `app/api/main.py`, after the private routes. The template’s [operation IDs](https://github.com/fastapi/full-stack-fastapi-template/blob/7578e890e346fad139e34ce8900fd6b72ef7ccb1/backend/app/main.py#L14-L15)
need a tag. Using `api_router` keeps the API prefix and registers the
routes before the frontend. The [CurrentUser dependency](https://github.com/fastapi/full-stack-fastapi-template/blob/7578e890e346fad139e34ce8900fd6b72ef7ccb1/backend/app/api/deps.py#L30-L49)
already checks the active user.

```python
if settings.FASTAPI_ENV == "development":
    import os
    from uuid import UUID

    from app.api.deps import CurrentUser
    from report_jobs.routes import reports

    def report_owner(user: CurrentUser) -> UUID:
        return user.id

    def approved(owner: UUID, key: str, revision: str, batch: dict[str, object]) -> bool:
        return (
            str(owner) == os.environ.get("REPORT_APPROVED_OWNER")
            and key == "march"
            and revision == "c30f883cd0d825adebbfa73f635be3e89ac3d5fa3bfb42c727e70d6f8bd30407"
            and batch == {"invoices": [50, 75], "payment": 125}
        )

    if database := os.environ.get("REPORT_DB"):
        api_router.include_router(reports(database, report_owner, approved), tags=["reports"])
```

The operator chooses one UUID on the server. The approval covers only
`march`, those amounts in cents and the reviewed `calculation.py` bytes.
Changing the file requires a new review. Clearing the grant blocks new
submissions. Work already accepted can still finish.

## Test recovery without signing in

Review [check_full_stack.py](check_full_stack.py) and save it beside
`app/` in `backend/`. Running it approves only the synthetic 125-cent test.
Use the reviewed template locally. If you have added startup hooks that
contact services, disable them before testing.

```sh
uv run --offline --no-sync python -IB check_full_stack.py
```

The test uses a temporary SQLite file, two fictional users and the real
app router. It supplies synthetic settings in a clean process, away from
the template's `../.env`, and blocks SQLAlchemy connections. It ignores
any existing `REPORT_DB`. The queue disappears when the test exits.

Expect 403 for 126 cents and for the wrong user, then 202 for the approved
125 cents. The submitting process exits without reading the response body.
A fresh app reads `pending` without another approval or POST. A separate
worker finishes the calculation. The last app checks `succeeded` with
`minimumInvoices` equal to 2. Both reads verify the ID, revision and input
digest. A second user gets 404 before and after pickup.

## Optional signed-in trial

For this trial use your configured development backend and a disposable
user. Remove the test script. Initialize once outside the checkout. Save
the absolute path and use the same file after every restart. Stop if any
setup step fails.

```sh
state=$(mktemp -d "$HOME/report-demo.XXXXXX") &&
  export REPORT_DB="$state/jobs.sqlite" &&
  printf '%s\n' "$REPORT_DB" &&
  python3 -EBS -m report_jobs init "$REPORT_DB"
```

For a dashboard trial, [add the report buttons](full-stack-client.md)
and follow that guide instead of sending the manual POST below.

Read the disposable user's ID from [`GET /api/v1/users/me`](https://github.com/fastapi/full-stack-fastapi-template/blob/7578e890e346fad139e34ce8900fd6b72ef7ccb1/backend/app/api/routes/users.py#L124-L126).
Only after approving that user and batch, set `REPORT_APPROVED_OWNER` to
that UUID in the development server's environment. Start the backend with
the same `REPORT_DB`. In the authenticated client, POST
`{"invoices":[50,75],"payment":125}` to `/api/v1/reports/march`, run the
worker once and GET the same path.

```sh
python3 -EBS -m report_jobs work "$REPORT_DB"
```

This picks the oldest pending request for the current revision. Keep the
same private file and release across restarts. Follow the [router guide](app_jobs/README.md#connect-your-existing-app)
for recovery and adapting the calculation.
