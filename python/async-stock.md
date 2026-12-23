# Can an asyncio task finish after my app exits?

No. A task created by `asyncio.create_task` lives only in that process.
For a small refresh you can repeat, await the task before shutdown.
When accepted work must survive a restart, save it on disk and let another
process pick it up.

## Try a local forecast

Use Python 3.11+ with SQLite and a source checkout. Start in
`python/`. The [example](async_stock.py) needs only the standard library.
It uses one synthetic shop and makes no HTTP requests.

```sh
python3 -BS -m unittest -v test_async_stock
```

Review [the calculation](first_worker/local.py). Run this block in Bash or
Zsh when ready to approve one local request. It refuses an existing directory.
Expect `ready` and then `pending`. Stop on any failure.

```sh
(
  umask 077
  app="$PWD/async_stock.py" &&
  mkdir "$HOME/async-stock-demo" &&
  cd "$HOME/async-stock-demo" &&
  python3 -BS "$app" prepare stock.sqlite3 > revision.txt &&
  revision=$(cat revision.txt) &&
  python3 -BS "$app" read stock.sqlite3 "$revision" &&
  python3 -BS "$app" approve stock.sqlite3 "$revision"
)
```

The caller has exited. From `python/` in a fresh shell, run the worker once
and read the result. Expect `succeeded` with 49,415 stockouts. A second
pickup returns `{"saved": false}` without repeating the calculation.

```sh
(
  app="$PWD/async_stock.py" &&
  cd "$HOME/async-stock-demo" &&
  revision=$(cat revision.txt) &&
  python3 -BS "$app" read stock.sqlite3 "$revision" &&
  python3 -BS "$app" pickup stock.sqlite3 "$revision" &&
  python3 -BS "$app" read stock.sqlite3 "$revision"
)
```

## After cancellation or a lost reply

Use this checkout's `python/` directory on your app's import path. The CLI
package omits this adapter. Import `async_stock` and call
`async_stock.prepare(database)` once outside the event loop.
Store the revision privately before approval. Call
`await async_stock.submit(database, revision)` only after approval.
Cancelling that await cannot stop a write already running in a thread.
Recover with `await async_stock.read(database, revision)` on the same file.

- For `pending`, use the separate worker. For `succeeded`, read the saved result.
- For `unconfirmed`, stop and reconcile the missing receipt. Never resend automatically.
- A `ready` read can race a write. Once the old caller and its thread have
  stopped, read again. Any approval must be a fresh decision.

Keep the database and journal on private, persistent local disk shared by
both processes. Keep the original code while work is pending. Use one worker.
Two processes can both calculate before one saves the answer. After an
interruption, a pickup can repeat an unfinished calculation.
