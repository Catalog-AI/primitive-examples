# Run a stock comparison after a Slack bot stops

Would a shop run out less often with 325 units instead of 275? Type `/stock-check compare shelf 275 325`. The bot saves two scenarios together and acknowledges privately. You can stop the bot here. A separate Python process runs each simulation. After restart, `/stock-check show shelf` returns progress or the result to the same user in the same workspace.

## Try it without Slack

From the repository root, use Python 3.11+, SQLite, [uv](https://docs.astral.sh/uv/) and Bash or Zsh. The first `uv` command downloads Bolt and the Slack SDK if needed. Use a fresh `stock.sqlite` and stop if `init` fails.

```sh
cd python
python3 -m slack_stock.worker init stock.sqlite

try_stock_check() {
  uv run --no-project --with slack-bolt==1.31.2 --with slack-sdk==3.53.0 \
    python -m slack_stock.demo stock.sqlite "$@"
}

try_stock_check compare shelf 275 325
python3 -m slack_stock.worker work stock.sqlite
try_stock_check show shelf
python3 -m slack_stock.worker work stock.sqlite
try_stock_check show shelf
```

Each command starts a new process. The [offline fixture](demo.py) dispatches synthetic input through Bolt with a test identity. It opens no Slack connection. The first check reports `1/2 ready`. The second shows the saved comparison.

```text
shelf · 100,000 simulated months per stock level
275 units · stockout in 76.95% of months · 29.27 missing units/month
325 units · stockout in 21.99% of months · 4.29 missing units/month
```

The [local worker](../first_worker/local.py) uses the same simulated demand for both counts. Each month has 30 days with demand from 0 to 20 units a day. The average includes months with no shortage. Use synthetic stock levels only.

## Add the command to an existing Bolt app

Register [`/stock-check`](https://docs.slack.dev/interactivity/implementing-slash-commands/) on an app with the [`commands` scope](https://docs.slack.dev/reference/scopes/commands/). Check for a name collision first. Keep your existing Slack request verification and workspace authorization. With this repository’s `python/` directory on the import path, add the listener to your synchronous `App` before starting it. Use a separate private database initialized as above.

```python
from slack_stock.command import register

register(app, "/absolute/path/to/stock.sqlite")
```

Run `python3 -m slack_stock.worker work /absolute/path/to/stock.sqlite` once per pending scenario on the same machine. The worker takes the oldest pending scenario across users. The worker never posts to Slack. For a continuously running bot, arrange recurring pickup and monitor failures.

- `/stock-check compare shelf 275 325` explicitly queues the local work. Choose two increasing whole numbers from 0 to 600. Start the name with a letter and use up to 24 lowercase letters, digits or hyphens. If a reply is lost, repeat the same command. The original pair is reused. Changed inputs need a new name.
- `/stock-check show shelf` only reads. Both commands take workspace and user IDs from the verified Slack payload. They return an ephemeral reply using the current command. This still works after a [temporary response URL expires](https://docs.slack.dev/interactivity/handling-user-interaction/).

[Slack requires acknowledgement within three seconds](https://docs.slack.dev/tools/bolt-python/concepts/acknowledge/). To confirm a durable save, this listener performs one short local transaction before `ack()`. The SQLite lock wait is 50 ms. Slow storage or app middleware can still exceed Slack’s deadline. Keep calculation and network calls out of this path.

The private file holds workspace and user IDs, labels, counts and answers. Restrict access and set retention and per-user limits before wider use. A crash can repeat a calculation. The worker saves one answer per scenario. There are no hosted jobs or service keys.

## Check restart and ownership

From `python/`, run the [tests](test_command.py) with the same two dependencies.

```sh
uv run --no-project --with slack-bolt==1.31.2 --with slack-sdk==3.53.0 \
  python -m unittest -v slack_stock.test_command
```
