# Give a Pydantic AI tool a FastAPI worker

Which invoices add up to a payment of 125 cents? Approve the search and close the chat. A separate process finds the smallest number of invoices. The same FastAPI route can show the status and the answer when you return. [The demo](invoice_chat.py) uses synthetic data and Pydantic AI's `TestModel`, with no open port, paid model or hosted service.

## Try it

Use Bash or Zsh on macOS or Linux, with uv and Python 3.11 to 3.14. This example selects 3.13. Setup may download Python and packages. Stop on any error.

- **Without a checkout**, [download the ZIP and verify its SHA-256](https://github.com/primitivesystemsdev/examples/releases/tag/invoice-chat-a6cc7652). Follow the README inside `pydantic-fastapi-worker/`.
- **With a checkout**, start in a fresh, trusted `python/` folder with no `.venv` and follow the steps below.

```sh
uv venv --python 3.13 .venv &&
uv pip install --python .venv/bin/python --only-binary :all: \
  pydantic-ai-slim==2.84.0 fastapi==0.168.3 httpx==0.29.0
```

Create the queue on a private, persistent disk and keep the printed path.

```sh
DIR=$(mktemp -d "$HOME/invoice-chat.XXXXXX") &&
DB="$DIR/jobs.sqlite" &&
printf '%s\n' "$DB" &&
.venv/bin/python -EBS -m first_worker.app_jobs init "$DB"
```

Review the two synthetic invoices for 50 and 75 cents in [the chat command](invoice_chat.py). Here `approve` stands in for the decision in your app. Approve once.

```sh
.venv/bin/python -B invoice_chat.py ask "$DB" approve
```

The chat reports `pending` and exits. You can close the terminal now. Open another one, return to the same `python/` folder and set `DB` to the printed path in quotes. If you kept the terminal open, `DB` is already set.

Read the receipt, run one job, then read again. The worker uses only the Python standard library.

```sh
.venv/bin/python -B invoice_chat.py read "$DB" &&
.venv/bin/python -EBS -m first_worker.app_jobs work "$DB" &&
.venv/bin/python -B invoice_chat.py read "$DB"
```

Expect `pending`, `Saved a result.`, then `succeeded` with `"minimumInvoices": 2`.

Keep that database. To look up the result later, run only the `read` command.

## Decline or recover

Try declining on a fresh queue.

```sh
NO_DIR=$(mktemp -d "$HOME/invoice-chat.XXXXXX") &&
NO_DB="$NO_DIR/jobs.sqlite" &&
.venv/bin/python -EBS -m first_worker.app_jobs init "$NO_DB" &&
.venv/bin/python -B invoice_chat.py ask "$NO_DB" reject
```

This queues nothing, so `read` would report `missing` and exit with an error. A POST without matching approval gets a 403.

If the app loses a reply, the job may still be saved. After `unconfirmed`, check with `read` on the original database. A `missing` result is local to one owner and ID. Check both and the database path before considering another request. A `conflict` means the saved job differs from this one. Keep the original input and worker.

## Connect your app

The demo uses a fixed owner and an in-process test client. In a signed-in app, mount [the same routes](first_worker/app_jobs/routes.py) with your own authentication and approval checks.

```python
from first_worker.app_jobs.routes import reports

app.include_router(
    reports(database, current_owner, approved), prefix="/api"
)
```

- **Selection.** Build `Selection` from the signed-in owner, stored invoices, payment, calculation revision and a unique saved ID. The tool accepts no model arguments.
- **Approval.** Show the exact batch. `approved` returns `True` only for a saved decision matching owner, ID, revision and batch. Save the messages and deferred call privately while waiting, as in [the paused chat](CHAT.md#resume-the-same-chat-after-approval).
- **Status.** GET `/api/reports/{key}` as the same owner and match the revision and input hash. The chat gets only the state. Your app shows the result.

Keep the selection and approval in the app. See [the integration notes](first_worker/app_jobs/README.md) before replacing the demo client.

## Limits and tests

The app and worker share a private SQLite file on one machine. Each [`work` command](first_worker/app_jobs/__main__.py) picks up the oldest pending job for its calculation revision. Run one worker at a time and keep the calculation free of side effects. The demo uses a fresh database so only one job is waiting. A deployment with separate disks needs shared durable storage.

[Optional tests](test_invoice_chat.py) assert separate processes, declines, lost replies, owner isolation and exact approval.

```sh
.venv/bin/python -B -m unittest -v test_invoice_chat
```
