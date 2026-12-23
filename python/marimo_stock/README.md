# Finish a forecast after closing marimo

Would 30 more units let a shop meet demand in 80% of months? Use the same
100,000 simulated months to compare two stock levels. The notebook saves
each request in SQLite. A separate terminal command does the calculation,
even when the notebook server is stopped.

## Try it

Use [uv](https://docs.astral.sh/uv/), Git and Python 3.11+ with SQLite.
Save [`forecast.py`](forecast.py) in a new private folder outside your project.
It's the only file you need. On macOS or Linux you can fetch it with

```sh
mkdir -m 700 stock-notebook && cd stock-notebook &&
  curl -fsS https://raw.githubusercontent.com/primitivesystemsdev/examples/main/python/marimo_stock/forecast.py -o forecast.py
```

Stop if the download fails. Review the script and its dependency list.
The first launch downloads marimo and the
[pinned Python starter](https://github.com/primitivesystemsdev/examples/tree/708ae8403abca45acf64bc3fa5983c0482e46424/python).
The calculation uses synthetic data on your computer and needs no account.

1. In that folder, run `uvx marimo==0.26.1 run --sandbox --host 127.0.0.1 --token forecast.py`.
2. Choose **Approve 300**. Wait for **pending**, then stop marimo with Ctrl+C.
3. From the same folder, run `uv run forecast.py --work 300`.
4. Run the command from step 1 again. The saved result shows **50.585%**
   of months without a stockout.
5. Choose **Approve 330**. In a second terminal in the same folder run
   `uv run forecast.py --work 330`, then choose **Refresh results**.
   At **82.244%**, 330 units meet the target. Move the target to 85%.
   Neither option qualifies. The saved results stay the same.

Only the level you approve can run. Repeating the command reads its saved
result. If approval was interrupted and the state is **unconfirmed**, approve
the same level again within one hour to reuse the request. After an hour,
keep the old file and use a new folder for a fresh local comparison.
No worker runs automatically.

Use one local user and one worker at a time. Keep `stock-notebook.sqlite`
private. Anyone with access can see or change both requests. Use a new
folder for a clean comparison.
