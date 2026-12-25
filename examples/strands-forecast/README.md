# Check a stock forecast in a later Strands session

Will 350 units cover at least 95% of months? Ask once, close the app, run
the simulation in a separate process, then check the answer from a fresh
session. No chat history, cloud account or model key is needed.

Using the TypeScript SDK for Strands? [Save and reopen a latency report](../own-function/strands/README.md).

## Overview

This retail example uses [direct tool calls in Strands](https://strandsagents.com/docs/user-guide/sdk/tools/using-tools/)
to exercise two single-tool agents. A local model stub disables inference.
The Python app owns the plan ID `winter-1` and asks for approval outside
the tool. Primitive's local worker stores the request and result in SQLite.

```text
First session    propose_forecast → app asks buyer → request winter-1
Separate process                                   → work-checked winter-1
Later session    read_forecast    → confirm winter-1 → result-checked if ready
```

Neither agent can approve a plan or run the simulation. The reader returns
only the ID, status and two counts. The worker uses synthetic daily demand
from 0 to 20 units for each day in a 30-day month.

## Setup

Use Python 3.11+, npm and Node 24.24+ on 24.x or 26.15.1+ on 26.x on
macOS or Linux. Start in the directory containing this README. Make a
private copy on a local disk that persists between sessions. Installation
downloads the SDK and worker generator.

```sh
demo=$(mktemp -d "$HOME/strands-forecast.XXXXXXXX") &&
  cp main.py test_main.py exercise.py requirements.txt "$demo/" &&
  cd "$demo" &&
  pwd &&
  python3 -m venv .venv &&
  .venv/bin/python -m pip install -r requirements.txt &&
  npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.28.0 --init --forecast
```

Keep the printed directory path. Review `main.py`, `forecast-worker/forecast.ts`,
`forecast-worker/sample.json` and `forecast-worker/first-job/job.json`.
Skip the generator's separate exercise. Leave the files unchanged.

## Ask, then close the app

```sh
.venv/bin/python -I main.py ask
```

The proposal calls for 10,000 simulated months with seed 2026 and 350 units
in stock. Type `yes` to save it. Any other answer declines and stops before
saving. Expect `{"id": "winter-1", "status": "pending"}` after approval.
The app can now exit. Nothing picks up a request automatically.

## Check the original plan

Open a new terminal in the same private directory. Even if you lost the
reply after approving, run only the read command first.

```sh
.venv/bin/python -I main.py read
```

- For `pending`, check whether a worker is already running. If none is
  running and you want to execute the reviewed code with your permissions,
  run the commands below.
- For `succeeded`, the answer is already available. Skip the worker.
- On `conflict`, `wrong_plan`, `unconfirmed` or a command error, stop and
  check the original directory, input bytes and job definition. A lost
  reply can mean the save succeeded. Use `read` again before taking any
  other action. Never use `ask` to check a previous request.

```sh
node forecast-worker/first-job/worker.mjs work-checked winter-1 --timeout-ms 30000 < forecast-worker/sample.json
.venv/bin/python -I main.py read
```

Expect 623 stockouts in 10,000 simulated months. The 350 units covered
**93.77%** of months, below the 95% target. Run `read` again to retrieve
the same result without recalculating it.

## Run the whole example in one command

After setup, review [exercise.py](exercise.py). It copies the app and seven
unmodified worker files to a temporary directory. It uses a simulated buyer
and a real local queue. It leaves the queue in your demo directory alone.

```sh
.venv/bin/python -IB exercise.py
```

First the buyer declines. No queue is created. After approval, a new agent
reads the pending receipt. The worker then finishes the job and a fresh
agent counts 623 months out of stock. The check removes its temporary copy.

## Test and adapt

```sh
.venv/bin/python -IB -m unittest discover -v -s . -p test_main.py
```

The tests replace the worker process with synthetic replies, including
a timeout after submitting. Install the SDK for the fifth test, which
checks each agent's registered tools and calls them directly.

This is a single-user example. For a shared app, authorize each request
and read against a stored owner and plan revision. Save the ID and exact
input bytes before submitting. Give a changed plan a new revision. Keep
the queue private and on persistent storage. When finished, remove only
the private demo directory if you no longer need its saved result.
