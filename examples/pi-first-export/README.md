# Save a local worker request from Pi

Choose **/first-job** to queue a request for an existing TypeScript or
JavaScript function. Exit Pi before running your code. **/first-export**
runs a complete synthetic CSV example instead.

## Try it in an empty project

Use a reviewed checkout named `examples`, the npm build of [Pi](https://pi.dev/)
1.11.0 and Node 24.24.0+ on the 24.x line. Review [the extension](index.js)
and the [local CLI](../first-worker.mjs) first. Pi extensions run with your
permissions. These commands use the checked-in
[`first-worker@0.8.1`](../first-worker-package/README.md). They register no
model tools and make no downloads, model calls or hosted requests.

For the sample, start in the directory **containing** the checkout.
Run this in Bash or Zsh to make a private sibling outside any workspace
package patterns. Skip this block if you already have your own app.

```sh
mkdir -m 700 pi-worker-trial &&
cd pi-worker-trial &&
mkdir src &&
cp ../examples/examples/own-function/src/report.ts src/ &&
cp ../examples/examples/own-function/sample.json .
```

For your own app, start in the trusted package that owns the function.
Prepare a small, synthetic `sample.json` in that directory. Adjust the
extension path below for the location of the checkout.

```sh
pi --offline --no-session --no-tools --no-mcp --no-extensions \
  --no-skills --no-prompt-templates --no-context-files \
  -e ../examples/examples/pi-first-export
```

Pi still loads the explicit `-e` path. Review any trust prompts. Select the
command in the slash menu. If it's missing, quit. Unrecognized text can
reach a model. `--offline` limits startup traffic and `--no-session` disables
saving the session.

## Queue your function

Select **/first-job** with no arguments. Enter `./src/report.ts#buildReport`
for the [sample](../own-function/README.md), or a project-relative file
and named export. Use forward slashes and omit shell quotes, even for
paths containing spaces. Choose a pure ESM function.
Use a file ending in `.mjs` or a `.ts` file that Node can load with type stripping.

Check the destination before confirming. Pi checks the original UTF-8
bytes of `sample.json`, creates `first-job` and saves `report-1` in SQLite.
Keep `first-job/requests.sqlite` private. A fresh process verifies `pending`
without importing your code. The command leaves the caller and any
existing `first-job` directory alone.

Exit Pi. Review `first-job/job.json`, [the worker](../function-worker.mjs),
your module and its imports. In a new terminal at the same project root,
use the same Node version and check the saved status. If it is `pending`,
`work-next` picks up one request without an ID. This step runs your code
with your normal permissions.

```sh
node first-job/worker.mjs status report-1
node first-job/worker.mjs work-next
node first-job/worker.mjs result report-1
```

Compare the saved result with the expected answer. The sample has 20
requests, a p95 of 260 ms and two over budget. After interruption,
check status before retrying. A pending calculation can repeat. Keep the
code and input unchanged. See [recovery and limits](../first-job.md).

## Run the CSV example

Select **/first-export** and confirm the destination. The command
creates `first-export`, saves a synthetic request and starts a separate
[worker](../first-export/worker.mjs). A retry returns the same SHA-256
and a final check finds an idle queue. Exit Pi and inspect the result.

```sh
cd first-export &&
node worker.mjs status november &&
node --test worker.test.mjs
```

Expect `succeeded`, 100,000 rows and 2,377,880 bytes. If interrupted after
confirmation, inspect the directory first. For a complete starter with a
pending November request, run `node worker.mjs work-next` inside it.
[Read the CSV and adapt the worker](../first-export/README.md).

## Keep the commands in this project

From `pi-worker-trial`, use `pi install --local ../examples/examples/pi-first-export`
if you want Pi to remember the path in `.pi/settings.json`. Keep the reviewed
checkout available. Start Pi normally in the trusted project to load the
installed extension. Use `pi remove --local ../examples/examples/pi-first-export`
to remove the reference. Your worker and database stay in place.

The [first-worker guide](../../skills/first-node-csv-worker/SKILL.md)
covers adapting this single-user example. Web apps also need durable
storage, dispatch and access checks.
