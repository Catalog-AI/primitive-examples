# Stockroom weekly forecast

Simulate future sales from weekly counts. With Python 3.11+ you can
run the model and SQLite worker offline using the standard library.
The [optional FastAPI server](#run-a-weekly-forecast-after-fastapi-stops)
needs two additional packages.

## Extract into a new folder

[Download the ZIP and verify its checksum](https://github.com/primitivesystemsdev/examples/releases/tag/stockroom-weekly-v0.2.0).
If you already extracted it, enter `stockroom-weekly/` and start with the sample.
To extract a new copy, start in the download folder in Bash or Zsh on macOS
or Linux. If `my-stockroom` exists, choose a fresh folder.

```sh
mkdir -m 700 my-stockroom &&
  python3 -I -m zipfile -e stockroom-weekly.zip my-stockroom &&
  cd my-stockroom/stockroom-weekly
```

## Check the sample

```sh
python3 -EBS -m stockroom stockroom/weeks.csv
```

Look for `"p90":199`, the 90th percentile of 5,000 simulated four-week totals.
Weeks are sampled independently, which ignores seasonality and trends.
Add `--horizon 10` for ten weeks and look for `"p90":484`.

## Check a browser replay or your own CSV

In the [Stockroom demo](https://primitive-stockroom.vercel.app/), run a forecast and choose **Download replay**. Back in
`stockroom-weekly`, use the path to the unchanged download.

```sh
python3 -EBS -m stockroom "$HOME/Downloads/forecast-replay.json"
```

Python reruns the sample and checks all six result fields. The JSON already
specifies the horizon, seed and trials. Those options are for CSV files only.

For your own counts, keep a private CSV outside this folder. Follow
[weeks.csv](stockroom/weeks.csv) with the exact header `week,units` and
4–520 consecutive Mondays in `YYYY-MM-DD` format, oldest first. Use whole
counts from 0 to 1,000,000 without leading zeros, quotes, spaces or blank
rows. Use zero only for known zero sales. Omit customer and item details.
Both formats require regular UTF-8 files of at most 16,384 bytes.

```sh
python3 -EBS -m stockroom "$HOME/private/weeks.csv" --horizon 10
```

## Run a weekly forecast after FastAPI stops

Choose this path if you want an API to approve the job and a separate
worker to finish it. If you only need the terminal, [use a batch](#save-a-request-and-run-it-yourself).

From `stockroom-weekly/` on macOS or Linux with SQLite, run this once for
a new ten-week forecast. The `--fastapi` option needs version 0.2.0 or later.

```sh
python3 -EBS -m stockroom stockroom/weeks.csv --horizon 10 --fastapi "$HOME/weekly-api" &&
  cd "$HOME/weekly-api"
```

The command creates a private folder with the calculation and the exact
counts and settings. Nothing is approved or running. To stage your own
case, start in a fresh folder with your CSV path and options, or use the
downloaded JSON path without options.

Review `first_worker/model.py` and follow [the generated README](stockroom/FASTAPI.md)
to approve, stop the server, finish the job and check its receipt.
Only the server needs FastAPI and Uvicorn. To resume an existing job, use
its original folder and revision. Never stage another copy to recover it.

## Save a request and run it yourself

This part needs macOS or Linux and Python with SQLite. Choose a folder that
does not exist. To save a different case, replace `stockroom/weeks.csv`
below with the JSON path or your CSV path and options. Python checks a
replay before staging. No worker starts and nothing is approved.

```sh
python3 -EBS -m stockroom stockroom/weeks.csv --batch "$HOME/stockroom-batch" &&
  cd "$HOME/stockroom-batch"
```

Keep the folder private. It contains the counts and settings. Check the
calculation and saved input in `first_worker/model.py`, then prepare once.

```sh
revision=$(python3 -EBS run_batch.py prepare) &&
  echo "$revision" &&
  python3 -EBS run_batch.py status "$revision"
```

Expect `ready`. Save the revision. Approve once, only if you accept that exact
code and input.

```sh
python3 -EBS run_batch.py approve "$revision"
```

Expect `pending`. You can now close the terminal and open another one.
Return to the same saved folder and set `revision` to the exact value you
saved. Run one worker at a time.

```sh
python3 -EBS run_batch.py work "$revision" &&
  python3 -EBS run_batch.py status "$revision"
```

For the four-week sample, expect `succeeded` and a `p90` of 199. Repeating
`work` for a completed revision returns the saved result. For new input or
settings, return to `stockroom-weekly` and use a new folder and revision.

If the terminal closes early, wait for the old process to stop. Return to
the saved batch folder (`$HOME/stockroom-batch` in this example). Run
`python3 -EBS -m first_worker receipt` there to recover the revision and state. Stop if the revision differs from yours. Follow
the [recovery steps](first_worker/BATCH.md#if-a-reply-is-lost-or-a-command-fails)
in the saved folder’s `BATCH.md` before trying again.
