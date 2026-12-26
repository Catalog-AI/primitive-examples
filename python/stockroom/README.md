# Replay a Stockroom forecast in Python

How much stock covers 90% of the next four weeks’ simulated sales? The
[Stockroom demo](https://primitive-stockroom.vercel.app/) draws from 12
weeks of sample sales. The Python calculation uses the same draws. It
needs Python 3.11+ and the standard library. No Node install, account or
network connection is needed to run it.

To try this without cloning the repository, [download the worker ZIP](https://github.com/primitivesystemsdev/examples/releases/tag/stockroom-weekly-v0.1.0)
and follow its [short guide](../stockroom-weekly.md). On macOS or Linux,
you can check the download from that folder with Python 3.11+.

```sh
python3 -I -c 'from pathlib import Path; import hashlib; print(hashlib.sha256(Path("stockroom-weekly.zip").read_bytes()).hexdigest())'
```

Compare the output with `a3a6f058d22b7ce02b5aee796c89d82f2895a68199a233735a92fa4ae4ff1f0a`
before extracting it. Stop if they differ. The ZIP contains the Python
source, worker, sample, guide and license. Use the checkout for the notebooks.

Using Jupyter? [Compare four and ten weeks](../stockroom.ipynb) in a
local Python kernel. Change the available stock to see how each gap
changes. The notebook uses synthetic data and leaves the optional batch
to a separate terminal.

Tracking daily sales in Grist? [Check for missing days and save weekly
totals](grist/README.md) before running the forecast.

## Start with the sample

From the examples repository root in Bash or Zsh, run these commands.

```sh
cd python
python3 -EBS -m stockroom stockroom/weeks.csv
python3 -EBS -m stockroom stockroom/weeks.csv --horizon 10
```

Look for `p90` of **199 units** at four weeks and **484 units** at ten
weeks. These are the 90th percentiles of 5,000 simulated totals with
seed 7. Sampling weeks independently ignores seasonality and trends.

## Check a browser download

In Stockroom, choose the forecast period, run the simulation and select
**Download replay**. From the same `python/` directory, run this command
with your saved file.

```sh
python3 -EBS -m stockroom "$HOME/Downloads/forecast-replay.json"
```

The [download](https://github.com/primitivesystemsdev/nextjs-web-worker/blob/d20eaa2fff662dc99d7b9a5b12764626544741b4/lib/replay.ts)
contains the SDK revision, 12 synthetic counts, horizon, seed, trial count
and six expected fields. Python checks all six against a fresh calculation.
Compare with the **90th percentile** under **Run a forecast**. The chart
uses the exact distribution and can give a different answer. The stock
slider doesn't affect the download.

Keep the replay unchanged. To try another horizon, run the sample again
in the browser and save the new download. The [original Python inventory
example](../README.md) simulates daily demand over 100,000 months. Its
stockout count answers a different question.

## How many weeks can you wait for a delivery?

[Try the marimo notebook](https://molab.marimo.io/github/primitivesystemsdev/examples/blob/main/python/stockroom/lead_time.py/wasm)
or [read the source](lead_time.py). The browser loads the notebook and
runtime. The sliders use 12 precomputed sample forecasts.

With 180 units available, the shop can cover three weeks at the 90th
percentile. Change stock to 199 to cover four weeks or 484 to cover ten.
Choose **Download replay** to take the selected forecast into Python.
Use the browser download command above to recalculate it, or [save a
request for a separate worker](#finish-in-another-python-process).
Only the lead time changes the download.

## Use your weekly totals

Keep a private `.csv` outside the checkout. Follow [weeks.csv](weeks.csv)
with the exact header `week,units`, then 4–520 consecutive Mondays in
`YYYY-MM-DD` order, oldest first. Use whole counts from 0 to 1,000,000
without spaces, leading zeros, quotes or blank rows. Record a zero only
for a known zero. Include only completed weeks. Both file types need UTF-8
and a regular file of at most 16,384 bytes.

The [SDK converter](https://github.com/primitivesystemsdev/typescript-sdk/blob/eb05ca440bdd3fa66c356e2449219ffe247e791e/examples/forecast/weekly-counts.mts)
uses the same settings for CSV files. Use `--horizon` from 1 to 104, `--trials`
from 100 to 20,000 and `--seed` from 0 to 4294967295. Nothing is uploaded.

## Finish in another Python process

For a saved request, use one private folder per input on a machine with
persistent local disk and Python's SQLite support. Start in `python/`.
This command creates a new folder without approving work.

```sh
python3 -EBS -m stockroom stockroom/weeks.csv --horizon 10 --batch "$HOME/stockroom-ten" &&
  cd "$HOME/stockroom-ten"
```

To use a browser replay instead, replace `stockroom/weeks.csv --horizon 10`
with the path to your JSON download. The replay check runs before staging.
The folder contains the [existing batch worker](../first_worker/BATCH.md).
Only the counts and settings go into `first_worker/model.py`. Keep it
private. Review that file, then prepare once.

```sh
revision=$(python3 -EBS run_batch.py prepare) &&
  echo "$revision" &&
  python3 -EBS run_batch.py status "$revision"
```

Save the revision and folder. Expect `ready`. Only if you approve this
exact calculation and input, run the following command once.

```sh
python3 -EBS run_batch.py approve "$revision"
```

Expect `pending`. You can close this terminal. In a fresh shell, return to
the same folder and set `revision=SAVED_REVISION` using your saved value.
Run one worker at a time.

```sh
python3 -EBS run_batch.py work "$revision" &&
  python3 -EBS run_batch.py status "$revision"
```

Expect `succeeded`. The worker stores whole numbers. The ten-week sample
returns `p90` of 484 and `meanHundredths` of 46294, a mean of 462.94.
If a reply disappears, run `python3 -EBS -m first_worker receipt` in the
same folder. Follow the recovery steps in `BATCH.md` before trying again.
