# Add a report worker to the Full Stack FastAPI Template

A signed-in user asks how few invoices could explain a payment. Save the
approved request, stop the API, then run the calculation. On restart,
only the same user should see the result.

Use this for a pure calculation that can repeat after an interruption.
Keep quick work in the request and reuse an existing worker if it fits.
This optional example targets the [Full Stack FastAPI Template](https://github.com/fastapi/full-stack-fastapi-template/tree/7578e890e346fad139e34ce8900fd6b72ef7ccb1/backend)
in local development on one persistent disk. Keep the template’s own
sign-in and PostgreSQL database. SQLite holds just the job queue.

## Prepare a private queue

Start with a configured [local backend](https://github.com/fastapi/full-stack-fastapi-template/blob/7578e890e346fad139e34ce8900fd6b72ef7ccb1/backend/README.md#local-development)
and its existing Python 3.14 environment. Use Bash or Zsh from `backend/`
throughout. Review [the worker source](https://github.com/primitivesystemsdev/examples/tree/78f37bb746fa1b322c924fa1c5f9df520a7dbfd5/python/first_worker)
and save the [0.0.3 wheel](https://github.com/primitivesystemsdev/examples/releases/download/python-worker-78f37bb7/primitive_fastapi_forecast_demo-0.0.3-py3-none-any.whl)
in that directory. Check the digest against a trusted copy. The command
creates a new `report_jobs/` package without installing the wheel.

```sh
wheel=primitive_fastapi_forecast_demo-0.0.3-py3-none-any.whl
printf '%s  %s\n' 'f4f6f8e8a075c1f51d948e8c010973ee4f13125567c8809ab627706dd16797fe' "$wheel" |
  shasum -a 256 -c - &&
  PYTHONPATH="./$wheel" python3 -BPS -c 'from first_worker.scaffold import main; main()' report_jobs --app-jobs
```

Initialize once outside the checkout. Save the absolute path and use that
same file after every restart. Stop if any setup step fails.

```sh
state=$(mktemp -d "$HOME/report-demo.XXXXXX") &&
  export REPORT_DB="$state/jobs.sqlite" &&
  printf '%s\n' "$REPORT_DB" &&
  python3 -EBS -m report_jobs init "$REPORT_DB"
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

Save this temporary `check_report.py` in `backend/`. It substitutes two
fictional users in its own test process. Use only a local development
configuration with test data. Keep that override out of the
server. The test never opens a port.

```python
import sys
from types import SimpleNamespace
from uuid import UUID

from fastapi.testclient import TestClient

from app.api.deps import get_current_user
from app.core.config import settings
from app.main import app

if __name__ == "__main__":
    phase = sys.argv[1]
    path = settings.API_V1_STR + "/reports/march"
    user = SimpleNamespace(id=UUID(int=1))
    app.dependency_overrides[get_current_user] = lambda: user
    with TestClient(app) as client:
        if phase == "submit":
            batch = {"invoices": [50, 75], "payment": 125}
            changed = client.post(path, json={**batch, "payment": 126})
            assert changed.status_code == 403
            accepted = client.post(path, json=batch)
            assert accepted.status_code == 202
        reply = client.get(path)
        assert reply.status_code == 200
        receipt = reply.json()
        assert receipt["id"] == "march"
        assert receipt["revision"] == "c30f883cd0d825adebbfa73f635be3e89ac3d5fa3bfb42c727e70d6f8bd30407"
        assert receipt["inputSha256"] == "db9a9e44052b8ed579e7166d357fa98fde984fea07fc7d48c1010d4ba6d49879"
        assert receipt["state"] == ("succeeded" if phase == "done" else "pending")
        if phase == "done":
            assert receipt["result"] == {"minimumInvoices": 2}
        user.id = UUID(int=2)
        assert client.get(path).status_code == 404
        print(receipt["state"], receipt.get("result", ""))
```

After reviewing the script and calculation, run this once to approve the
125-cent test for the first user. The check also requires a 403 for 126 cents.

```sh
FASTAPI_ENV=development REPORT_APPROVED_OWNER=00000000-0000-0000-0000-000000000001 \
  uv run --no-sync python -EB check_report.py submit
```

Even if the submission reply was lost, check the original receipt before
pickup. Keep the same `REPORT_DB`. In a new shell, export the saved path first.
The check reads the saved request without another POST.

```sh
FASTAPI_ENV=development uv run --no-sync python -EB check_report.py pending &&
  python3 -EBS -m report_jobs work "$REPORT_DB" &&
  FASTAPI_ENV=development uv run --no-sync python -EB check_report.py done
```

Expect `pending`, then `succeeded` with `minimumInvoices` equal to 2.
If already complete, use `done` alone. Stop for a missing or mismatched
receipt. One worker invocation processes the oldest pending job for its
revision. Keep one worker and a dedicated file for this trial.

For a signed-in trial, remove the test script and use a fresh queue.
Read the disposable user's ID from [`GET /api/v1/users/me`](https://github.com/fastapi/full-stack-fastapi-template/blob/7578e890e346fad139e34ce8900fd6b72ef7ccb1/backend/app/api/routes/users.py#L124-L126).
Only after approving that user and batch, set `REPORT_APPROVED_OWNER` to
that UUID in the development server's environment. Start the backend with
the same `REPORT_DB`. In the authenticated client, POST
`{"invoices":[50,75],"payment":125}` to `/api/v1/reports/march`, run the
worker once and GET the same path. Follow the [router guide](app_jobs/README.md#connect-your-existing-app)
for recovery and adapting the calculation.
