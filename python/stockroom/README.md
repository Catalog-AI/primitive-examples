# Replay a Stockroom forecast in Python

How much stock covers 90% of the next four weeks’ simulated sales? The
[Stockroom demo](https://primitive-stockroom.vercel.app/) draws from 12
weeks of sample sales. The Python calculation uses the same draws. It
needs Python 3.11+ and the standard library. No Node install, account or
network connection is needed to run it.

To try this without cloning the repository, [download the worker ZIP](https://github.com/primitivesystemsdev/examples/releases/tag/stockroom-weekly-v0.2.0)
and follow its [short guide](../stockroom-weekly.md). On macOS or Linux,
you can check the download from that folder with Python 3.11+.

```sh
python3 -I -c 'from pathlib import Path; import hashlib; print(hashlib.sha256(Path("stockroom-weekly.zip").read_bytes()).hexdigest())'
```

Compare the output with `b80ab5a22ad02eed1131368e1a1abcff8fcfd72f7488e3c1f6ce0684b9872430`
before extracting it. Stop if they differ. The ZIP contains the Python
source, worker, sample, guide and license. Use the checkout for the notebooks
and the optional Streamlit app.

Have a CSV? [Try the weekly planner in your browser](https://primitive-stockroom.vercel.app/weekly/)
or [compare two delivery dates in Streamlit](#compare-an-on-time-delivery-with-a-delay-in-streamlit).
Both start with the same 12 weeks of sales.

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

## Hand a weekly forecast to FastAPI

From `python/` in this checkout or `stockroom-weekly/` in the new ZIP,
create a private project with one command. Staging uses the standard
library. It copies the validated counts
and settings, without starting a server, approving work or opening a queue.

```sh
python3 -EBS -m stockroom stockroom/weeks.csv --horizon 10 --fastapi "$HOME/weekly-api"
```

Replace `stockroom/weeks.csv` with the path to [your CSV](#use-your-weekly-totals),
such as `"$HOME/private/weeks.csv"`. For a browser replay, use the JSON path
and omit `--horizon 10`. Use a new folder for each new request.

Open `$HOME/weekly-api/README.md` for the [approval and restart steps](FASTAPI.md).
Only the server needs FastAPI and Uvicorn. If you have the original v0.1.0
ZIP, use [`--batch`](#finish-in-another-python-process). For a new FastAPI
project, use the 0.2.0 ZIP or this checkout.
Each folder has its own queue. Resume approved work in the original folder.

## Reopen a finished forecast in Streamlit

After the API and worker have stopped, you can still display the result.
Check that `python3 -EBS -m first_worker receipt` in the original project
shows `succeeded` and the revision you approved. Stop if either differs.

From `python/` in this checkout, replace `SAVED_REVISION` with that original
revision. The project can come from the ZIP. For a [CLI batch](#finish-in-another-python-process),
substitute its folder for `$HOME/weekly-api`.

```sh
python3 -EBS -m stockroom.result "$HOME/weekly-api" SAVED_REVISION "$HOME/weekly-view"
```

The [exporter](result.py) checks the receipt in read-only mode and writes
just six numbers to `result.json` in a new private folder. Save the reviewed
[Streamlit viewer as `main.py`](https://github.com/primitivesystemsdev/pythonguis-examples/blob/fbf05f698140394955043e863c3c79556e487f44/streamlit/demos/background-result/main.py)
beside that file. Keep the database, model and CSV in their original
locations. Using the Streamlit 1.69.0 environment [below](#compare-an-on-time-delivery-with-a-delay-in-streamlit), run

```sh
cd "$HOME/weekly-view" &&
python3 -m streamlit run main.py --server.address 127.0.0.1 \
  --browser.gatherUsageStats false --server.enableAgentApi false --server.headless true
```

Open the local URL. The ten-week sample shows `p90` 484 and
`meanHundredths` 46294, a mean of 462.94 units. Anyone who reaches the
page sees this snapshot. Keep it local. A new forecast needs a new export.

## Compare an on-time delivery with a delay in Streamlit

[The planner](planner.py) runs on a Streamlit server. Use your own machine
for both the server and browser. Widget values go to that server and
anyone who can reach it can see results from the same file. Keep the port
private. Avoid shared machines, tunnels and hosted deployments.

From `python/` with Python 3.11+ in a virtual environment, start with the
synthetic sample. The command binds to loopback and disables usage
reporting and the agent API.

```sh
python3 -m pip install streamlit==1.69.0 &&
python3 -m streamlit run stockroom/planner.py --server.address 127.0.0.1 \
  --browser.gatherUsageStats false --server.enableAgentApi false --server.headless true
```

Open the printed local URL. With 180 available, pushing delivery from four
to ten weeks changes the shortfall from 19 to 304 units. Set availability
to 200 and compare again. The shortfalls become 0 and 284. Check incoming
orders before using the estimate.

To use [your weekly totals](#use-your-weekly-totals), stop Streamlit with
Ctrl+C. Choose an absolute path on local disk outside the checkout. The
server reads it on each rerun. There is no upload widget.

```sh
weekly_csv="$HOME/private/weeks.csv"
python3 -m streamlit run stockroom/planner.py --server.address 127.0.0.1 \
  --browser.gatherUsageStats false --server.enableAgentApi false --server.headless true \
  -- --csv "$weekly_csv"
```

For your CSV, enter available stock after commitments. Enter `0` if none
is available. Changing the delivery times keeps your entry. Changing the
file path or contents clears it on the next rerun.

To save the later forecast, copy the displayed command and stop Streamlit.
Run it once in the same terminal with the file and `weekly_csv` unchanged.
If that folder already exists, choose a fresh destination.
The [CLI](__main__.py) reads the file again and writes a private copy of
the counts and settings. In that new folder review `first_worker/model.py`,
then continue at `prepare` [below](#finish-in-another-python-process).
Skip the sample staging command. Nothing runs automatically.

Run the [app tests](test_planner.py) with
`python3 -m unittest stockroom.test_planner` from `python/`.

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
