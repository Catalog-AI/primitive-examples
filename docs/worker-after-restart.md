# How do I finish a Node.js job after its caller exits?

Save a stock forecast in one terminal, lose the reply and finish the same job from another. The forecast simulates 10,000 months of demand against 350 units. The worker keeps requests and results in a local SQLite file.

Use macOS or Linux, Bash or Zsh, npm 11 and Node 24.24+ on 24.x or 26.15.1+ on 26.x. Check `node --version` and `npm --version` first. You need no checkout or account. npm downloads the CLI on first use.

## 1. Create the worker once

```sh
work=$(mktemp -d "${TMPDIR:-/tmp}/stock-forecast.XXXXXXXX") &&
cd "$work" &&
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.19.2 --init --forecast &&
pwd -P
```

Stop if setup fails. Copy the last printed line, the full path. Keep the folder until you finish the demo. If your tool opens a new shell for each block, `cd` there first.

```sh
cat forecast-worker/first-job/worker.mjs forecast-worker/first-job/job.json forecast-worker/package.json forecast-worker/forecast.ts forecast-worker/sample.json
```

Review the generated files before you continue. The worker runs `forecast.ts` with your normal permissions.

## 2. Save the request and lose the reply

```sh
node forecast-worker/first-job/worker.mjs request demo-1 < forecast-worker/sample.json > /dev/null
```

The shell discards the receipt on purpose. Don't send the request again, even if you saw an error. Close the terminal.

## 3. Check the save from a new terminal

Replace the path with the one you copied. `confirm` compares the ID, exact input bytes and job definition. It saves nothing and never runs the forecast.

```sh
cd '/PASTE/THE/PRINTED/PATH' &&
node forecast-worker/first-job/worker.mjs confirm demo-1 < forecast-worker/sample.json
```

| JSON `status` | Next step |
| --- | --- |
| `pending` | The request is saved. Go to step 4. |
| `succeeded` | The result is ready. Skip to step 5. |
| `conflict` | **Stop, even though the exit code is 0.** This ID has different input or a different job definition. |
| No status or a failed command | **Stop.** The save is unknown. Check the folder path. Don't resubmit or run setup again to find out. |

## 4. Finish only this job

```sh
node forecast-worker/first-job/worker.mjs work-next --id demo-1 --timeout-ms 60000 &&
node forecast-worker/first-job/worker.mjs result demo-1
```

Expect a `succeeded` receipt, then `{"trials":10000,"stockouts":623,"totalShortfall":9774}`. Demand exceeded stock in 6.23% of the simulated months. The 60-second limit applies to this pickup. If it fails or times out, make sure it has stopped and repeat step 3 before another attempt.

## 5. Recover the result without running it again

Repeat the step 3 command in any new terminal. After `succeeded`, run `node forecast-worker/first-job/worker.mjs result demo-1` to read the saved answer. To see a safe stop, check the same ID with 400 units.

```sh
printf '%s\n' '{"seed":2026,"stock":400,"trials":10000}' | node forecast-worker/first-job/worker.mjs confirm demo-1
```

Expect `conflict`. The saved job is unchanged. Use a new ID for new input. Your system may clear temporary folders, so create real work in a private folder on persistent disk.

To adapt this later, [use your own function](first-worker.md#move-a-typescript-function-out-of-the-request) or [save requests from your server](first-worker.md#queue-it-from-your-server).
