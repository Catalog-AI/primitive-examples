# How do I finish a Node.js job after its caller exits?

Save a stock forecast in one terminal, lose the reply and finish the same job from another. The forecast simulates 10,000 months of demand against 350 units. The worker keeps requests and results in a local SQLite file.

Use macOS or Linux, Bash or Zsh, npm 11 and Node 24.24+ on 24.x or 26.15.1+ on 26.x. Check `node --version` and `npm --version` first. You need no checkout or account. npm downloads the CLI on first use.

**Already sent the request in this 0.21.0 demo?** Go to [step 3](#3-check-the-save-from-a-new-terminal) with the original folder on the same disk. Another queue can have the same ID and input.

**Older worker or unsure of its version?** Stop here. Open `forecast-worker/first-job/README.md` and run its recovery steps from inside `forecast-worker`. Timed `work-checked` requires a worker generated with 0.21.0 or later. Updating the CLI leaves older workers unchanged.

## 1. Create the worker once

Use a private home directory on persistent local storage. A serverless function can lose this queue between calls.

```sh
work=$(mktemp -d "$HOME/stock-forecast.XXXXXXXX") &&
cd "$work" &&
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.21.0 --init --forecast &&
pwd -P
```

Stop if setup fails. Skip the commands printed by the CLI. Copy the full path on the last line and substitute it for `/PASTE/THE/PRINTED/PATH` in each block below.

```sh
cd '/PASTE/THE/PRINTED/PATH' &&
cat forecast-worker/first-job/job.json forecast-worker/package.json forecast-worker/forecast.ts forecast-worker/sample.json
```

Review the job definition, code and input. The worker runs `forecast.ts` with your permissions. You can inspect `worker.mjs`, `_serve.mjs` and `check-job-input.mjs` in `forecast-worker/first-job/`.

## 2. Save the request and lose the reply

```sh
cd '/PASTE/THE/PRINTED/PATH' &&
node forecast-worker/first-job/worker.mjs request demo-1 < forecast-worker/sample.json > /dev/null
```

The shell discards the receipt on purpose. Don't send the request again, even if you saw an error. Close the terminal.

## 3. Check the save from a new terminal

Open another terminal. `confirm` compares the ID, exact input bytes and job definition. Keep `sample.json` unchanged, including its line endings. This check saves nothing and never runs the forecast.

```sh
cd '/PASTE/THE/PRINTED/PATH' &&
node forecast-worker/first-job/worker.mjs confirm demo-1 < forecast-worker/sample.json
```

| JSON `status` | Next step |
| --- | --- |
| `pending` | The request is saved. Read step 4 before starting a worker. |
| `succeeded` | The result is saved. Skip to [step 5](#5-recover-the-result-without-running-it-again). |
| `conflict` | **Stop, even though the exit code is 0.** This ID has different input or a different job definition. |
| No status or a failed command | **Stop.** The save is unknown. Check the folder path. Don't resubmit or run setup again to find out. |

## 4. Finish only this job

`pending` means there is no saved answer yet. On the first pass you haven't started a worker. If you can't rule out an active worker, wait and repeat step 3.

```sh
cd '/PASTE/THE/PRINTED/PATH' &&
node forecast-worker/first-job/worker.mjs work-checked demo-1 --timeout-ms 60000 < forecast-worker/sample.json
```

Expect a `succeeded` receipt. The worker checks the input and job definition before running the forecast. It allows 60 seconds for the child process, including startup, then tries to stop it if still running.

**After a timeout, error or lost reply, the result may already be saved.** Go back to step 3. Only retry a pending job once the earlier worker has stopped. Nothing retries automatically.

## 5. Recover the result without running it again

After `succeeded`, read the saved answer from any new terminal on the same machine.

```sh
cd '/PASTE/THE/PRINTED/PATH' &&
node forecast-worker/first-job/worker.mjs result-checked demo-1 < forecast-worker/sample.json
```

Expect `{"trials":10000,"stockouts":623,"totalShortfall":9774}`. Demand exceeded stock in 6.23% of the simulated months.

Now try reading the same ID with 400 units. The pipe leaves `sample.json` untouched.

```sh
cd '/PASTE/THE/PRINTED/PATH' &&
printf '%s\n' '{ "seed": 2026, "stock": 400, "trials": 10000 }' |
  node forecast-worker/first-job/worker.mjs result-checked demo-1
```

Expect a nonzero exit and empty stdout. Repeat the first block in step 5 with the original file to see the same 623 stockouts. Use a new ID for new input.

To adapt this later, [use your own function](first-worker.md#move-a-typescript-function-out-of-the-request) or [save requests from your server](first-worker.md#queue-it-from-your-server).
