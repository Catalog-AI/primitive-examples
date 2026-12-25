# Run a Pydantic AI tool in a separate worker

A buyer asks for a forecast in chat. They approve the calculation, close the page and come back in another chat. The worker can keep going because the app saved the approved job in SQLite. The second chat only reads what the app has recorded.

Use this for a first job on one machine with a private, persistent disk. A quick tool can finish in the original request. Keep an existing queue if it already runs your jobs.

## Download the example

[Get the 21 KB ZIP and checksums](https://github.com/primitivesystemsdev/examples/releases/tag/pydantic-chat-3120bf31). Download `pydantic-ai-forecast.zip` and `SHA256SUMS` into the same directory. Run `shasum -a 256 -c SHA256SUMS` and compare the archive digest with `48cdf0420f6f8336f362b164904ab4ca1fb567c60e7d15291d81573727533aa0`. Open the extracted README for the same steps. You can also run them from a checkout.

Working with a coding agent? [Review the Pydantic AI worker skill](../skills/first-pydantic-ai-worker/SKILL.md) before adding it to a project. [Copy one guide from a checkout](../docs/plugins.md) or [install the Claude Code plugin](../docs/plugins.md#build-a-worker-in-claude-code).

## Try one approved forecast

Use Python 3.11 to 3.14 with SQLite. Start at a clean project root in Bash or Zsh. Review [the commands](local_chat.py), [tools](forecast_tools.py) and [worker](first_worker/local.py) first. Use a new directory without a `.venv` or `python/shop.sqlite3`.

```sh
python3 -m venv .venv &&
.venv/bin/python -m pip install --only-binary=:all: pydantic-ai-slim==2.84.0 &&
cd python
```

Only installation needs the network. The chats use Pydantic AI's [TestModel](https://pydantic.dev/docs/ai/guides/testing/) with live model requests disabled. The worker runs the actual simulation with the Python standard library.

Stay in the same shell. Each command starts a fresh process. This example uses a synthetic shop with 300 units in stock. Running `approve` stands in for the buyer approving 100,000 simulated months for that exact stock revision.

```sh
DB="$PWD/shop.sqlite3"
REV=$(../.venv/bin/python -BS local_chat.py prepare "$DB") &&
../.venv/bin/python -B local_chat.py approve "$DB" "$REV" &&
../.venv/bin/python -B local_chat.py read "$DB" "$REV"
```

Expect `{"state": "pending"}` twice. The first chat has exited. No worker has run yet. If setup fails or the request has a different state, stop and check that you have the original database and revision.

## Lose the worker reply

Run the worker and discard its output. Ask a fresh chat for status, let the app check the result once and ask again.

```sh
../.venv/bin/python -BS local_chat.py work "$DB" "$REV" >/dev/null &&
../.venv/bin/python -B local_chat.py read "$DB" "$REV" &&
../.venv/bin/python -BS local_chat.py refresh "$DB" "$REV" &&
../.venv/bin/python -B local_chat.py read "$DB" "$REV" &&
../.venv/bin/python -B local_chat.py read "$DB" "$REV" --share-counts
```

| Step | What you should see |
| --- | --- |
| First read | `pending`. The worker has saved the answer. The app hasn't checked yet. |
| Refresh | `succeeded`. The app recorded the completed forecast. |
| Second read | `succeeded`. Counts stay private. |
| Read with permission to share counts | 49,415 stockouts across 100,000 trials. |

Two workers can calculate the same forecast if they start together. Only one result is saved. Use this with a calculation you can repeat safely.

## Resume the same chat after approval

A job receipt is enough to look up a result. To continue the **same conversation**, you also need the messages. A model can ask for a status read and a new forecast in the same step. Only the forecast needs a decision.

Try [the paused run](paused_forecast.py) in the same shell from `python/`, using a second, new database.

```sh
CHAT="$PWD/chat.sqlite3"
ITEM=$(../.venv/bin/python -BS local_chat.py prepare "$CHAT") &&
../.venv/bin/python -B paused_forecast.py ask "$CHAT" "$ITEM"
```

The process saved the completed read, [message history](https://pydantic.dev/docs/ai/core-concepts/message-history/) and deferred call in SQLite and exited. Review the synthetic forecast. Use a new process to approve it, then let the worker finish.

```sh
../.venv/bin/python -B paused_forecast.py approve "$CHAT" "$ITEM" &&
../.venv/bin/python -BS local_chat.py work "$CHAT" "$ITEM" &&
../.venv/bin/python -BS local_chat.py refresh "$CHAT" "$ITEM" &&
../.venv/bin/python -B local_chat.py read "$CHAT" "$ITEM" --share-counts
```

Look at the first line. The original `forecast_status` result is still `ready`. The newly approved `request_forecast` is `pending`. Both belong to the resumed chat. The last line is a fresh lookup and contains the completed forecast.

To decline instead, replace `approve` with `decline` and stop after that command. The app records the decision for this pause. It won't let you reverse it. A decline leaves the stock revision available for a new request through the separate approval flow.

This demo accepts one pause per revision and one fixed pair of tools. It uses the public message and deferred tool APIs. It doesn't restore a provider session or configure a framework checkpoint store. Keep the saved history private, just like the chat itself. Only load history from your own trusted app storage.

## What belongs in the app

- Choose the owner and revision from authenticated app state. The demo has one local owner and no sign-in. The model never selects a database, customer or job.
- Use a [deferred tool](https://pydantic.dev/docs/ai/tools-toolsets/deferred-tools/) for the request. Show the exact inputs and cost before approving a real job. Declining a new request queues nothing. It cannot cancel a job that's already been accepted.
- Distinguish a lost submission reply from a lost worker reply. If the app says `unconfirmed`, it never saved the receipt. Reconcile the original request before doing anything else. The worker in this demo only picks up a confirmed request.
- Keep the database and its matching source together. A restored copy only knows what it contained at backup time. Start a new trial in its own directory.

Run the [worker tests](test_local_chat.py) and [pause tests](test_paused_forecast.py) from `python/` to check a decline, repeated approval, missing receipt, owner mismatch and two separate chats.

```sh
../.venv/bin/python -B -m unittest -v test_local_chat test_paused_forecast
```
