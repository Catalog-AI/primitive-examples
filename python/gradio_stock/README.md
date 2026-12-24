# Finish a forecast after the Gradio server stops

Will 300 units last the month? Queue one simulation, stop Gradio and
run the calculation in a separate process. When you reopen the app,
the page loads the result from SQLite. Change the margin per missed
sale without simulating another 100,000 months.

This example uses [Primitive's local Python worker](../first_worker/local.py)
on one machine. Anyone who can reach the app can queue and read the same
synthetic shop's forecast. Keep the loopback URL private. Leave sharing
off and use synthetic data only.

## Save a request

Use Bash or Zsh and a fresh checkout. This example was tested on Python
3.14 with SQLite and Gradio 6.34.0. Start at the repository root.
Installing the packages requires network access.

```sh
cd python &&
python3 -m venv .venv &&
.venv/bin/python -m pip install --only-binary=:all: gradio==6.34.0 &&
revision=$(.venv/bin/python -m gradio_stock prepare) &&
echo "$revision" &&
.venv/bin/python -m gradio_stock serve "$revision"
```

Keep the printed revision. Preparation creates `gradio-stock.sqlite`
and refuses to replace it. Stop if any step fails.

1. Open the printed `127.0.0.1` URL. Changing the margin leaves the
   forecast **Ready**.
2. Click **Queue one forecast**. Wait for **Pending**. Close the tab
   and stop Gradio with Ctrl+C.
3. In the same shell, finish the request and restart the server.

```sh
.venv/bin/python -m gradio_stock work "$revision" &&
.venv/bin/python -m gradio_stock serve "$revision"
```

Open the new local URL. Expect 49,415 stockouts in 100,000 simulated
months and 1,319,085 missed sales. Each new tab starts at $5 margin
per missed sale, giving an average lost margin of $65.95 per month.
Change it to $10 for $131.91. Only the display changes.

## Start the worker before clicking

For this alternative, start with a fresh demo. While the page shows
**Ready**, open another terminal in the same `python/` directory.
Replace the placeholder with the printed revision.

```sh
.venv/bin/python -m gradio_stock watch 'PASTE_THE_REVISION_HERE'
```

Click **Queue one forecast** within 60 seconds. The worker waits for
a confirmed request and exits after one calculation. Skip the manual
`work` step. A page left open does not poll. Click **Check saved forecast**
or open a new tab to see the answer.

## Recover a missing reply

From the same `python/` directory, set `revision` to the original printed
value if you changed shells. Restart `serve` with that revision if needed.
Check the saved forecast before taking another action. Only the queue
button approves work.

- **Ready** means nothing has been approved. A watch that times out
  exits with code 3 and starts no work. Start another watch if needed.
- **Pending** means the request is saved. If the worker stopped, run
  `work` once with the same revision. Keep one worker, the original code
  and the same private database. An interrupted calculation can repeat.
- **Unconfirmed** means the request may have been saved without a
  receipt. Stop and inspect it. Neither the worker nor the button retries it.
- A completed result can be read again after both processes exit.

## Test without Gradio

From `python/`, run the callback and worker tests using the standard library.

```sh
python3 -B -S -m unittest -v gradio_stock.test_demo
```
