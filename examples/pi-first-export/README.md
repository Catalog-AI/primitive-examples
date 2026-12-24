# Save a local worker request from Pi

Choose **/first-job** to queue a request for an existing TypeScript or
JavaScript function. Exit Pi before running your code. **/first-export**
runs a complete synthetic CSV example instead.

Load the extension from a pinned Git commit or from
[a checkout of this repository](#try-it-in-an-empty-project). The pinned
commit uses npm `first-worker` 0.11.0. The checkout uses its own
`first-worker.mjs`. After a lost reply you can check the saved input
without making another request.

## Use the pinned Git extension

Choose this if your app already has a trusted local function and a small,
synthetic `sample.json`. Use the npm build of Pi 1.11.0 and Node 24.24.0+ on
the 24.x line. [Review the extension at this commit](https://github.com/primitivesystemsdev/pi-first-worker/tree/e1be504de35d2b9a6e2b7a60efe47f63cc183ebd)
first. Replace the path below with the package directory that owns the
function and contains `sample.json`. Run the block in Bash or Zsh with Git and npm 11.

```sh
cd "/path/to/your-app" &&
npm_config_ignore_scripts=true pi --no-session --no-tools --no-mcp --no-extensions --no-skills --no-prompt-templates --no-context-files -e git:github.com/primitivesystemsdev/pi-first-worker@e1be504de35d2b9a6e2b7a60efe47f63cc183ebd
```

The first load fetches the Git repository and installs its one npm
dependency. npm install scripts are off, but the extension still runs with
your permissions as soon as Pi loads it. Pi can also make its own network
requests. If the pinned commit fails to load, stop. Keep the commit in the command.

Trust the project in Pi only if you trust its files. The commands require
that trust, then ask before creating a worker in your project. Select **/first-job** in the
slash menu. If it's missing, quit. Mistyped commands and other text can reach
a model. Follow [Queue your function](#queue-your-function) when prompted.

## Try it in an empty project

Use a reviewed checkout named `examples`, the npm build of [Pi](https://pi.dev/)
1.11.0 and Node 24.24.0+ on the 24.x line. Review [the extension](index.js)
and the [local CLI](../first-worker.mjs) first. Pi extensions run with your
permissions. These commands use the checked-in
[`first-worker`](../first-worker-package/README.md). They register no
model tools and make no downloads, model calls or hosted requests.

For the sample, start in the directory **containing** the checkout.
Run this in Bash or Zsh to make a private sibling outside any workspace
package patterns. Skip this block if you already have your own app.

```sh
mkdir -m 700 pi-worker-trial &&
cd pi-worker-trial &&
mkdir src &&
cp ../examples/examples/own-function/src/report.ts src/report.mts &&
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

Select **/first-job** with no arguments. Enter `./src/report.mts#buildReport`
for the [sample](../own-function/README.md), or a project-relative file
and named export. Use forward slashes and omit shell quotes, even for
paths containing spaces. Choose a pure ESM function in an `.mjs` file, or
an `.mts` or `.ts` file that Node can load with type stripping.

If the nearest `package.json` sets `"type": "commonjs"`, Node loads `.ts`
files as CommonJS. Keep that setting and put the function in a new `.mts`
file before queueing. Check any TypeScript helpers under the same
CommonJS setting too. Leave files used by an existing queue unchanged.

Check the destination before confirming. Pi checks the original UTF-8
bytes of `sample.json`, creates `first-job` and saves `report-1` in SQLite.
Keep `first-job/requests.sqlite` private. A fresh process verifies `pending`
without importing your code. The command leaves the caller and any
existing `first-job` directory alone.

Exit Pi. Review `first-job/job.json`, [the worker](../function-worker.mjs),
your module and its imports. In a new terminal at the same project root,
use the same Node version to check the saved request. Use the original
`sample.json`, including whitespace.

```sh
node first-job/worker.mjs confirm report-1 < sample.json
```

Read the JSON status. This check never saves another request or runs your
code. Stop on `conflict` even though the comparison exits successfully.
If the check fails, keep the original queue and don't resubmit.

For workers generated before 0.11.0, use
`node first-job/worker.mjs status report-1`. This only checks the ID.
Stop if you can't establish that the input matches. Keep the old worker
with its queue.

If the receipt says `pending` and no worker is active, pick up just that
request. This step runs your code with your normal permissions. If it
already says `succeeded`, run only the result command.

```sh
node first-job/worker.mjs work-next --id report-1 &&
node first-job/worker.mjs result report-1
```

To count the whole queue, run `node first-job/worker.mjs summary` from the
same root. With one new request, expect `{"pending":1,"completed":0}` before
`work-next` and `{"pending":0,"completed":1}` after it succeeds. Use `status`
to check one request. Workers generated before 0.9.0 have no `summary`.

Compare the saved result with the expected answer. The sample has 20
requests, a p95 of 260 ms and two over budget. A pending calculation can
repeat. Keep the code and input unchanged. See [how to check a lost
reply](../first-job.md#did-my-request-save).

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

These steps are for the checkout. From `pi-worker-trial`, use `pi install --local ../examples/examples/pi-first-export`
if you want Pi to remember the path in `.pi/settings.json`. Keep the reviewed
checkout available. Start Pi normally in the trusted project to load the
installed extension. Use `pi remove --local ../examples/examples/pi-first-export`
to remove the reference. Your worker and database stay in place.

The [first-worker guide](../../skills/first-node-csv-worker/SKILL.md)
covers adapting this single-user example. Web apps also need durable
storage, dispatch and access checks.
