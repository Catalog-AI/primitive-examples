# Can a Genkit tool finish a job after the chat closes?

Yes, if the tool saves the work somewhere a separate worker can read.
Here a Genkit tool pauses for a decision. You approve one stock forecast
and close the process after losing its reply. A new process can tell
you whether that forecast is pending or finished. It can't submit the job.

**Already tried the example?** [Check the original job](#check-the-original-job).
Keep the folder you started with. Running setup again gives you a different queue.

## Start a private trial

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x, npm 11 and Bash or Zsh.
The example uses a scripted model with Genkit 1.45.0. You don't need a model
provider, an API key or a Primitive account. npm downloads packages at setup.
Run this in an ordinary terminal outside Genkit dev mode. Leave telemetry off.

Choose one way to get the example.

- **Without a checkout**, [download the ZIP and check its SHA-256](https://github.com/primitivesystemsdev/examples/releases/tag/genkit-forecast-333a8638). It contains the source, tests, license and npm lockfile. Run the install below from the extracted `genkit-approved-forecast/` folder.
- **From a checkout**, review the files first. Copy them to a private directory outside your app. Run this from the repository root.

```sh
project=$(mktemp -d "$HOME/genkit-forecast.XXXXXXXX") &&
  src=examples/genkit-approved-forecast &&
  cp "$src/forecast.mts" "$src/forecast.test.mts" "$src/package.json" "$src/package-lock.json" "$project/" &&
  cd "$project" &&
  pwd -P
```

Save the printed path. Run each remaining block from there. Stop if any
command fails unless you're simulating a lost reply.

Read [the tool](forecast.mts), [tests](forecast.test.mts) and
[dependencies](package.json) first. Then install and generate the worker.

```sh
npm ci --ignore-scripts --no-audit --no-fund --workspaces=false --omit=optional &&
  test ! -e forecast-worker && test ! -L forecast-worker &&
  ./node_modules/.bin/primitive-first-worker --init --forecast
```

Review `forecast-worker/forecast.ts`, `sample.json` and `first-job/`.
Keep the original sample and newline. The forecast uses 350 units,
10,000 trials and seed 2026.

## Decide whether to save

```sh
(cd forecast-worker && node ../forecast.mts request) &&
  (cd forecast-worker && node ../forecast.mts decline)
```

Expect `approval_required`, then `declined`. Each command runs its own
Genkit interrupt. Neither creates a queue. This shows how to stop before
a save. Closing the process at this point loses the approval request.

If you want the forecast, choose **one** of the following commands.
Each starts a new interrupt for the same fixed sample and approves it in
that process. Only the saved job survives.

To get the receipt, run

```sh
(cd forecast-worker && node ../forecast.mts approve)
```

Expect `pending`. For the lost reply exercise, use this **instead of**
`approve` in a fresh trial.

```sh
(cd forecast-worker && node ../forecast.mts drop-reply)
```

This deliberately discards the successful reply, prints `unknown` and
exits 1. Close the terminal. Don't submit again.

## Check the original job

In a new terminal, return to the directory you saved. You should see
`forecast.mts` and `forecast-worker/` there. The check uses a new Genkit
session with one read tool. It needs neither the chat nor its tool call ID.

```sh
(cd forecast-worker && node ../forecast.mts check)
```

- `pending` means the request was saved. It might already be running.
- `succeeded` includes the result. You're done.
- On `unknown`, `conflict`, `not_found` or any error, stop. Check the
  original folder, input and access. An unknown result doesn't tell you
  whether a save happened. A new ID could run the calculation twice.

Only for a pending request you approved in this trial, with no other
worker running, review the pending list.

```sh
(cd forecast-worker && node first-job/worker.mjs pending)
```

Require exactly `{"ids":["route-demo-1"],"more":false}`. To run that
calculation once, start a separate process. It checks the saved input against the original file before running and stops after 60 seconds.

```sh
(cd forecast-worker && node first-job/worker.mjs work-checked route-demo-1 --timeout-ms 60000 < sample.json)
```

Even if you lost the worker's reply, check from the original directory.

```sh
(cd forecast-worker && node ../forecast.mts check)
```

A completed run gives

```json
{"status":"succeeded","result":{"stockoutPercent":6.23}}
```

That's 623 stockouts in 10,000 trials. Genkit receives only the percentage.
You can check the underlying counts with
`node forecast-worker/first-job/worker.mjs result route-demo-1`.

## Use this pattern in your app

Create a fresh tool set per authenticated operation. The model gets no
input fields. Your server resolves the owner, an immutable revision, a unique
job key and the exact approved input bytes. Show that revision to the person
making the decision. Check authorization again on save and before returning
a result. Never use a chat message or restart metadata as permission.

The [Genkit interrupt](https://genkit.dev/docs/js/interrupts/) pauses the
tool call. The local [Primitive first worker](../first-worker-package/README.md#forecast-stock-for-a-serverless-app)
keeps the job in SQLite. Both processes need one private, persistent disk.
Use synthetic data. A temporary filesystem can lose a saved job. If your app
needs multiple hosts, [compare a standalone calculation locally](../bring-a-job/README.md#compare-a-forecast-saved-through-http)
before choosing where it should run.

Run the checks in the private trial directory after setup. Each test uses
its own copy of the generated code and starts without a database.

```sh
node --test forecast.test.mts
```
