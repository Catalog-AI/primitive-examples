# A background worker for a Node.js function

Save a request in SQLite, let the caller exit and finish the job in a
separate Node process that you run. The app and worker share one private
disk that must survive restarts, such as on a laptop or VPS.

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x, with npm 11. npm downloads the
package on first use. The local worker needs no account, API key or server.

**Using OpenCode V2?** [Choose where to run a slow report](#choose-a-worker-in-opencode)
before you set up a queue. The plugin is optional.

To get your first saved CSV, [create the CSV worker](#keep-a-worker), then
[save the finished file](#save-the-finished-csv).

For an existing app, [use a function you already have](#run-a-function-from-your-app)
or [return 202 and check the result after the server restarts](#return-202-for-your-own-function).
In Nuxt, [save a CSV export from a server handler](https://github.com/primitivesystemsdev/examples/tree/main/examples/first-worker-package/nuxt).
In SvelteKit, [try the community add-on](https://github.com/primitivesystemsdev/examples/blob/main/examples/own-function/sv/README.md#start-a-fresh-app) in a fresh app.
In containers, [keep the queue on a Docker volume](#keep-the-queue-on-a-docker-volume).

Not sure a worker fits? See where a sample 90-second report should run.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --where --demo
```

The demo returns `"path":"local_worker"` because its report outlasts a
10-second request, must finish after the tab closes and has no queue yet, while
its app and worker share a private, persistent disk. This is a suggestion from
sample answers. It uses only the supplied answers.

[Answer the seven questions for your own job](#where-should-a-90-second-report-run).
If they lead to a queue you already have, the request itself, the browser or
your own database, you can skip this worker.

A serverless app's disk is disposable and can lose the queue. Finish a
calculation on your own machine, then
[stage it for a serverless app](#take-a-finished-calculation-to-a-serverless-app).
If you have no function yet, [start with a stock forecast](#forecast-stock-for-a-serverless-app)
or [preview its guide for coding agents](#try-the-packaged-guide-with-tanstack-intent).
[The optional hosted sample](#without-a-persistent-host) runs a fixed synthetic
export on shared capacity.

## Test a crash without creating a project

What if the worker saves a CSV and stops before it can acknowledge the job?
Run the two cases below with synthetic data. The check uses temporary
SQLite files and leaves no project behind. npm can cache the package.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --json
```

The command exits 0. Inside each case, `exits: [42, 0]` means the worker
stopped after saving and then succeeded on retry. Both CSVs have the same
100,000 rows. Check `records` even when `csvsEqual` is true. Reusing the ID
leaves one record. Changing it leaves two. Stop if the counts differ from these.

To try a job you can come back to, [keep the CSV worker](#keep-a-worker)
or [start with an editable TypeScript report](#run-your-first-typescript-job).

## Before running a worker in your app

Check `node --version` in the app and worker environments. On Node 26,
[upgrade both before processing JSON](https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability).
Restart both processes on the patched runtime. Updating the CLI leaves
previously generated code and saved requests in place.

Already have a queue from 0.6.x? Its generated files stay in place. Finish
pending work with the original worker on Node 24. Use a fresh directory or a
new queue name for a Node 26 worker. Keep the old queue to look up old IDs.

Want to know how many reports can finish in a minute?
[Replay a burst of six jobs](#how-many-workers-do-i-need) before choosing a queue.

## Run your first TypeScript job

In an empty private directory, create an editable report with three synthetic
invoice amounts. Keep the absolute path to this folder. Run each command on
its own from here and stop on any error.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --init --example
```

A fresh directory starts a separate queue. If you already tried saving the
job, go straight to `confirm` in your original folder. Keep the same worker
and the original `sample.json`, including the newline.

Review `invoice-worker/report.mts` and `invoice-worker/first-job/job.json`.
Preview runs the function with your permissions and prints its answer
without saving a request.

```sh
node invoice-worker/first-job/worker.mjs preview --input-file invoice-worker/sample.json
```

Expect `{"count":3,"total":250}`. To save the same input as `demo-1`, run this once.

```sh
node invoice-worker/first-job/worker.mjs request demo-1 --input-file invoice-worker/sample.json
```

The receipt should say `pending`. Close the terminal. In a new terminal,
return to the same directory. Even if you missed the receipt, you can check
the saved request without submitting it again.

```sh
node invoice-worker/first-job/worker.mjs confirm demo-1 --input-file invoice-worker/sample.json
```

Read the JSON `status`. Stop on errors or `conflict`, which also exits with
code 0. For `succeeded`, skip to `result-checked`. For `pending`, run the worker
only if no other worker is already processing the request.

```sh
node invoice-worker/first-job/worker.mjs work-checked demo-1 --input-file invoice-worker/sample.json
```

After `succeeded`, read the result.

```sh
node invoice-worker/first-job/worker.mjs result-checked demo-1 --input-file invoice-worker/sample.json
```

Expect the same 23 bytes as the preview, `{"count":3,"total":250}`.
The total is in cents. Keep a sum this small inline in a real app.
Use a worker for a longer calculation that needs to finish after the caller exits.

The [generated guide](https://github.com/primitivesystemsdev/examples/blob/main/examples/first-job.md)
covers the client and foreground worker. Use the copy in
`invoice-worker/first-job/README.md` for this example’s paths. Its commands
run from inside `invoice-worker/`. Try the HTTP route below before
[editing the invoice report](#edit-the-invoice-report).

### Start the worker before the request

You can also leave a worker waiting and send it a job from a second terminal.
This optional example needs macOS or Linux. If you've already tried `wait-1`,
go straight to `confirm` below.

Finish `demo-1` first and use the same private folder in both terminals. Make
sure no other worker is running. Check that
`node invoice-worker/first-job/worker.mjs summary` shows `"pending":0`, because
the worker takes the oldest request first.

In terminal A, start a worker that stops after one job or a minute without work.

```sh
node invoice-worker/first-job/worker.mjs serve --max-jobs 1 --idle-timeout-ms 60000
```

If it prints usage and exits with status 2, stop. Use these flags only with workers created by 0.28.0 or later.
Once it prints `Ready. Press Ctrl-C to stop.`, submit the request once from
terminal B.

```sh
node invoice-worker/first-job/worker.mjs request wait-1 --input-file invoice-worker/sample.json
```

When idle, the worker waits up to ten seconds between checks. Terminal A then
prints `Completed 1.` and `Job limit reached. Stopped after 1 completed.`
In terminal B, check the saved request.

```sh
node invoice-worker/first-job/worker.mjs confirm wait-1 --input-file invoice-worker/sample.json
```

After `succeeded`, read the result. Expect `{"count":3,"total":250}` again.

```sh
node invoice-worker/first-job/worker.mjs result-checked wait-1 --input-file invoice-worker/sample.json
```

If terminal A prints `Idle limit reached. Stopped after 0 completed.`, the
worker ran out of waiting time. That message doesn't tell you whether `wait-1`
was saved, since a request can arrive after the last check. Run `confirm` and
never submit it again. If the status is `pending`, make sure the worker in
terminal A has exited and no other pickup is active, then finish the job.

```sh
node invoice-worker/first-job/worker.mjs work-checked wait-1 --input-file invoice-worker/sample.json
```

On `conflict`, a missing receipt or any error, stop and check the original folder, ID and input. Finish `wait-1` before the examples below.

### Use a file in an editor task

In a worker generated by 0.26.0 or later, you can replace `< sample.json`
with `--input-file sample.json` for `preview`, `request`, `confirm`,
`work-checked` and `result-checked`. This also works when a task starts
Node directly with no shell. Pass each argument separately.

```json
["first-job/worker.mjs", "confirm", "demo-1", "--input-file", "sample.json"]
```

Use the directory containing `first-job/` as the working directory. Put
`--input-file` and its path last, after any timeout. The worker ignores
stdin and reads up to 256 KiB of UTF-8 JSON from a regular file. Choose
a file you trust, keep it unchanged and avoid symbolic links. Relative
paths start at the caller’s working directory. Quote paths with spaces
in a shell.

The flag applies to the generated worker. The setup CLI still reads
staging and comparison inputs from stdin. Installing a new CLI leaves
earlier workers unchanged.

### Compare the invoice before choosing a host

If your app runs on temporary disk, keep the queue on your development
machine. You can check whether a standalone job returns the same answer
without uploading code, creating an account or starting another request.

After `demo-1` succeeds, use the same folder as above. Keep the original
`sample.json`, including its newline. Staging asks the local worker to
confirm that request. npm may download the CLI.

```sh
cd invoice-worker &&
scratch=$(mktemp -d "${TMPDIR:-/tmp}/invoice.XXXXXXXX") &&
stage="$scratch/review" &&
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --stage-job demo-1 measure "$stage" < sample.json &&
cat "$stage/jobs/"*
```

Read all three files. The job takes `{"items":[50,75,125]}` and passes
`[50,75,125]` to the original function. The next step runs that function
with your permissions. If you trust it, continue in the same shell.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --compare-job "$stage" < sample.json
```

Expect `{"mode":"local","matchesSavedResult":true,"job":"measure"}`.
Stop on any error. The comparison checks the same 23-byte answer. If
you want an offline estimate, [check the invoice bundle](#check-a-30-second-job-locally)
in the same shell. Return to the parent directory with `cd ..` before
following the HTTP example.

## Forecast stock for a serverless app

Use this example if you're considering a serverless worker and have no
function to try. It estimates how often a month's demand exceeds your stock.
Run it on your machine, then check a standalone copy against the saved answer.
You need no repository checkout, credential or deployment.

Start in a private directory that has no `forecast-worker/` folder. Run every
command for this example from that same directory, in Bash or Zsh.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --init --forecast &&
cat forecast-worker/forecast.ts forecast-worker/sample.json forecast-worker/package.json forecast-worker/first-job/job.json
```

If setup fails, stop.

**Stop here and read the files.** The next commands run `forecast.ts` with
your normal permissions. Continue only if you trust the code.

```sh
node forecast-worker/first-job/worker.mjs request demo-1 < forecast-worker/sample.json &&
node forecast-worker/first-job/worker.mjs work-next --id demo-1 &&
node forecast-worker/first-job/worker.mjs result demo-1
```

The sample simulates 10,000 months with 350 units in stock. Each month adds up
30 days of random demand, from 0 to 20 units a day. The fixed `seed` makes the
answer repeatable.

- `trials` is the number of simulated months.
- `stockouts` counts the months when demand exceeded stock. Divide it by
  `trials` to estimate the chance of running out.
- `totalShortfall` adds up the missing units across all months. Divide it by
  `trials` for the average shortfall per month.

Expect `{"trials":10000,"stockouts":623,"totalShortfall":9774}`. Demand is
synthetic. Use your own data and model for purchasing decisions.

Leave `sample.json` and `forecast.ts` unchanged. Once `demo-1` succeeds, stage
a standalone copy. Staging and comparing run locally and upload nothing.

```sh
(cd ./forecast-worker &&
  npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --stage-job demo-1 measure review < sample.json) &&
cat forecast-worker/review/jobs/*
```

If staging fails, stop. **Read all three files before comparing.** The next
command runs this code with your permissions. Continue only if you trust every line.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --compare-job forecast-worker/review < forecast-worker/sample.json
```

Expect `{"mode":"local","matchesSavedResult":true,"job":"measure"}`.
Stop on any error. Keep `comparison.json` private. Keep `forecast-worker/review/` out of Git.
To stage again, replace `review` with an unused name in each command.

A match means the staged code returned the same answer **on your machine**.
Nothing has been uploaded. If you only need a local worker, you can stop here.

For a hosted trial, first [check the bundle](https://github.com/primitivesystemsdev/examples/blob/main/examples/bring-a-job/README.md#check-the-npm-forecast)
locally. Start from this same directory, even in a new shell.
You need the verified CLI 0.2.0, Node 24.24+ on 24.x and approval to download
`esbuild@0.28.2`. The dry run uploads and deploys nothing. The guide includes
an optional budget check.

Before you [connect the app](https://github.com/primitivesystemsdev/examples/blob/main/examples/bring-a-job/README.md#connect-the-app),
you’ll need a verified account and workspace credit. Review and approve the
code upload, then separately approve spending credit on a run.
In Next.js, [check the saved forecast](https://github.com/primitivesystemsdev/examples/blob/main/examples/bring-a-job/FORECAST.md#add-a-status-control)
after the original request ends.

## Return 202 for your own function

Can the HTTP process exit before a report finishes? If the web app and
worker share one persistent local disk, try this with Node and a new folder.
This exercise calls the handler directly with Fetch requests. It opens no
port and uses a synthetic account. No application credentials are needed.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --init --forecast &&
cd forecast-worker &&
cat forecast.ts sample.json route-demo.mjs first-job/job.json
```

Stop on any error. Keep the original folder. The CLI also prints a separate
CLI exercise for `demo-1`. Skip that exercise for this example.

Review the files. To approve the sample, run this once inside
`forecast-worker/`. The process exits after the POST.

```sh
node route-demo.mjs save
```

Expect `202 {"status":"pending"}`. Close the terminal. Even if you lost
the response, reopen the **same** `forecast-worker/` and check with GET.

```sh
node route-demo.mjs read
```

For `202` with no worker running, finish only this approved request, then
read again. If it already succeeded, skip the work command. Stop on any
error or other status. Never create another request to check the first one.

```sh
node first-job/worker.mjs work-checked route-demo-1 < sample.json &&
node route-demo.mjs read
```

Expect `200 {"status":"succeeded","result":{"trials":10000,"stockouts":623,"totalShortfall":9774}}`.

For your app, [generate a worker for your own function](#run-a-function-from-your-app)
and import `createJobHandler` from `./first-job/route.mjs`. The
[generated guide](https://github.com/primitivesystemsdev/examples/blob/main/examples/first-job.md#let-a-web-request-start-work)
shows the two callbacks your server supplies.

- `lookup` verifies the session, owner and revision on every call. It checks
  approval and CSRF for a save. Return the globally unique key and exact
  JSON bytes your app stored for that revision, or `null` to deny access.
- `selectResult` validates the saved result and returns only the fields that
  belong in the response. The handler checks read access again before it replies.

Use an empty POST for an approved request and GET for a status check. After
a lost reply, check with GET. A missing record returns 503. A different
input or job definition for the same key returns 409. Keep the original
queue and files in both cases. The handler needs Node and direct access
to the generated files. Keep it out of browser and edge bundles.

## Accept jobs over HTTP

For the invoice example, open `route.mjs` in `invoice-worker/`. Its `handleInvoiceRequest` takes
an unread Web `Request` and the signed-in owner's ID. Await its `Response`.
For strict TypeScript, keep `route.d.mts` beside `route.mjs` and import the
`.mjs` file. If the import reports TS7016 in an unchanged 0.19.3 project,
[copy the missing declaration](https://github.com/primitivesystemsdev/examples/blob/main/examples/invoice-job/README.md)
into that worker. Keep the queue in place.

A POST to `/invoices` saves the job and returns 202 with a `Location`.
A GET there returns 202 while the job is pending and 200 once it succeeds.
A repeat POST with the same amounts in order still returns 202 after completion.
GET the returned URL for the result. A confirmed mismatch returns 409.
If the reply is lost, POST the same body to `/invoices/requests/confirm` as
the same owner. This checks the ID, ordered amounts and job definition
without submitting work. It returns 200 with the status and URL, never
the total. Stop on 409. A 503 leaves the save unconfirmed. Check the
original queue before retrying an approved request.

This route ships with examples created by 0.12.0 or later. Updating the CLI
leaves earlier projects unchanged. Since 0.19.2, generated routes reject duplicate
`id` or `cents` fields on both POSTs with HTTP 400. Earlier routes could keep
only the last value. If a body had repeated fields, compare the saved request
with the original invoice before pickup. See `route.md` beside the handler.

You can try the handler without a server. Finish `demo-1` first, then save
this as `try-route.mjs` in `invoice-worker/`.

```js
import { setTimeout } from "node:timers/promises";
import { handleInvoiceRequest } from "./route.mjs";

const owner = "user-1"; // Your server gets this from its own auth check.
const url = "http://localhost/invoices";
const post = await handleInvoiceRequest(new Request(url, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ id: "november", cents: [50, 75, 125] }),
}), owner);
// Stop here on an error. A GET could find an older invoice with this ID.
if (post.status !== 202) throw new Error(`POST returned ${post.status}`);

const location = new URL(post.headers.get("location"), url);
let reply;
for (let attempt = 0; attempt < 30; attempt++) {
  reply = await handleInvoiceRequest(new Request(location), owner);
  if (reply.status !== 202) break;
  await setTimeout(1000);
}
console.log(reply.status, await reply.text());
if (reply.status !== 200) process.exitCode = 1;
```

From the directory that contains `invoice-worker/`, run
`node invoice-worker/try-route.mjs`. While it polls, open a second terminal
in that same directory and pick up the job.

```sh
node invoice-worker/first-job/worker.mjs work-next
```

In your app, check the session or token first and pass on the account ID it
belongs to. Here `authenticate` stands for your own check.

```js
import { handleInvoiceRequest } from "./invoice-worker/route.mjs";

export async function invoices(request) {
  const user = await authenticate(request);
  if (!user) return new Response(null, { status: 401 });
  return handleInvoiceRequest(request, user.id);
}
```

Send `POST /invoices`, `POST /invoices/requests/confirm` and
`GET /invoices/:id` to this function.
Leave the request body unread. Choose an owner ID that never changes and
never take it from a header, query or body the caller controls. Add rate
limits before real traffic and [keep the worker running](#leave-the-worker-running)
as a separate process. In those commands, replace `first-job` with
`invoice-worker/first-job`.

- **Two owners** can both use the ID `november` for their own invoices.
  Change `user-1` to `user-2` in the script and run the worker again to try it.
- **Lost reply?** A GET alone cannot tell you which amounts were saved.
  Confirm the original invoice before reading its result. Use a new ID for
  new amounts.

An optional test runs the handler in a fresh private copy. It opens no port
and leaves your queue alone.

```sh
(cd ./invoice-worker && node --test route.test.mjs)
```

### Edit the invoice report

Finish pending work before editing `invoice-worker/report.mts`. After the edit,
review your code and create a new queue. Run this from the directory that
contains `invoice-worker/`.

```sh
(cd ./invoice-worker &&
  npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --init --from './report.mts#buildReport' --name v2)
```

If setup fails, stop. If the original worker used `--separate-state`, add that
flag after `--name v2`, inside the parentheses, and
[prepare a fresh volume](#keep-the-queue-on-a-docker-volume)
for the new queue. Preserve the old one for outstanding requests.

From the same directory, check the edit.

```sh
node invoice-worker/first-job-v2/worker.mjs preview < invoice-worker/sample.json
```

The original route still imports `./first-job/client.mjs`. Give new invoices
a separate route using `./first-job-v2/client.mjs` and the matching worker.
Keep old status URLs on the original queue.

## Run a function from your app

Suppose `./src/report.ts` exports a pure function called `buildReport`.
It takes one JSON value and returns a plain JSON value or a promise for one.
Use a trusted ESM project with a Node-compatible `.ts` or `.mjs` entry.
In a CommonJS package, use `.mts` for the ESM TypeScript file. You can keep
the package type and use `./src/report.mts#buildReport` below.
Run from the package that owns the file. Before saving a request, verify
that plain Node can import your trusted module. Node ignores `tsconfig.json`
paths and bundler aliases. Include the actual extension in relative imports
such as `./lib/rows.ts`. The [module check](https://github.com/primitivesystemsdev/examples/blob/main/examples/first-job.md#check-the-module-before-saving-a-request)
runs top-level code. Review the module and its dependencies first.

### Can this function run on its own?

If you’re deciding whether to move a TypeScript calculation to a serverless
app, check its imports before creating a queue. For example, in a CommonJS
app with an ESM export in `src/report.mts`, run this from the app directory.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --check-entry './src/report.mts#buildReport'
```

The check uses Node’s experimental VM modules in a separate process. It
links the export without running your file or loading its imports. It reads
the saved entry and checks its digest if you omit the path. It never opens
the queue. If the check finds a runtime import or re-export, keep that job
local or isolate the calculation in a new file.

A successful check can’t tell you whether the export is callable or what
it does at runtime. Review the source for dynamic imports, `require()`,
side effects and dependencies on the file name before running it.

### Create the worker

Choose a small synthetic `sample.json` that your calculation understands.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --init --from ./src/report.ts#buildReport
```

Once you've reviewed the code, run this in the worker environment.

```sh
node first-job/worker.mjs check-module
```

Expect `{"status":"loaded"}` and exit code 0. This imports the pinned module
and checks the export without calling your function or opening the queue.
It can't check imports inside the function until the function runs.

If an import like `@/lib/rows` works in your app but fails here, use the
relative path to the file, such as `./lib/rows.ts` from `src/report.ts`.
If you edit the entry, repeat setup with `--name v2` and use `first-job-v2`
throughout. Run the check again before saving anything.

```sh
node first-job/worker.mjs request report-1 < sample.json
```

After a `pending` receipt, open another terminal in the same directory.
Review `first-job/job.json` and your code before starting it. Here,
`work-next` imports your function. Your module and its dependencies run with
your normal permissions. The worker can repeat a
calculation after interruption, so leave email, payments and other external
effects out of the function.

```sh
node first-job/worker.mjs work-next --id report-1 &&
node first-job/worker.mjs status report-1 &&
node first-job/worker.mjs result report-1
```

Repeat the first request with identical bytes. You should get the saved
receipt. A further `work-next` reports `idle` if no other request is waiting.
Keep inputs and results within 256 KiB each. Keep the SQLite directory
private. This local starter provides no accounts, scheduling or isolation.

### Take a finished calculation to a serverless app

Once your request has succeeded, copy the calculation into a standalone job
and check that it gives the same answer. You need no repository checkout or
account, and the CLI uploads nothing.

Use a named export from one self-contained `.ts` or `.mts` file. The review
copy is always `jobs/calculation.ts` inside an ESM package. The original
file stays where it is. [Check the entry](#can-this-function-run-on-its-own)
first. Use a synthetic [list like the invoice](#compare-the-invoice-before-choosing-a-host)
or a JSON object with
numbers, booleans or strings of 1–100 UTF-16 code units. Arrays can hold
1–1,000 numbers or 1–1,000 flat records with the same fields and types.
For `{"parcels":[{"grams":350}]}`, each parcel needs exactly one numeric
`grams` field. Pass the exact bytes saved with the request. Keep the original
queue mounted if you use separate state.

The local worker accepts up to 256 KiB of input. The hosted limit includes
the `{"input":…}` wrapper. A top-level list also needs an `items` field.
An object that already has an `items` field stays as it is. Staging counts
UTF-8 bytes after serializing the request. If it is too large, keep the original request and run a smaller
sample with a new ID.

Hosted results must fit in 64 KiB of UTF-8 JSON, including quotes and escapes.
Staging checks the saved byte count. If your worker omits it, run a fresh
sample with a current worker in a separate app.

In Bash or Zsh with npm 11, start in your trusted app root. The same ID
and input can have different answers in different queues. Staging runs the
selected worker’s read-only `confirm` command. Choose **one** queue.

- For `first-job/`, use the command below as written.
- For `first-job-v2/`, insert `--name v2` immediately after `"$stage"` on the
  `--stage-job` line. Use the label you chose during setup. Keep any separate
  state volume mounted. A missing queue stops staging.

Check the queue name printed by the command. If it is wrong, stop. Keep
the original files and choose a fresh staging path. The comparison uses
the staged files and needs no queue label.

Replace `report-1` with your completed ID and `measure` with your job name.
Keep `measure` to match the bundle guide linked below. For the stock forecast,
use [its own staging commands](#forecast-stock-for-a-serverless-app) instead.
These steps set a 30-second limit. If your job needs longer, use
[the steps for longer jobs](#stage-a-job-that-takes-over-30-seconds).

```sh
scratch=$(mktemp -d "${TMPDIR:-/tmp}/bring-job.XXXXXXXX") &&
stage="$scratch/review" &&
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --stage-job report-1 measure "$stage" < sample.json &&
cat "$stage/jobs/"*
```

**Stop here and read all three files.** Check the calculation, wrapper and
input schema. The next command runs this code with your filesystem
permissions. Continue in the same terminal only if you trust every line.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --compare-job "$stage" < sample.json
```

Expect `{"mode":"local","matchesSavedResult":true,"job":"measure"}`.
Stop on any error. Keep `comparison.json` private. Each new staging run needs
a fresh path.

#### Check a 30-second job locally

For an optional local build, stay in this shell with Node 24.24+ on 24.x.
Use the [verified CLI 0.2.0](https://primitivesystems.dev/docs/install) from a separate
project. Replace the `cli` path below. Get permission to download the builder,
its platform binary and the same first-worker package. No checkout is needed.

```sh
(
cli="/absolute/path/to/node_modules/.bin/primitivectl"
umask 077
set -C
[ -x "$cli" ] || { echo "Set cli to your verified primitivectl path." >&2; exit 1; }
[ -n "$scratch" ] && [ "$stage" = "$scratch/review" ] && [ -f "$stage/comparison.json" ] ||
  { echo "Use the same shell as the stage and comparison." >&2; exit 1; }
npm install --prefix "$stage" --workspaces=false --ignore-scripts --include=optional --no-save --package-lock=false esbuild@0.28.2 &&
(cd "$stage" && "$cli" validate jobs/measure.ts --json > "$scratch/validate.json") &&
(cd "$stage" && "$cli" deploy --dry-run jobs/measure.ts --json > "$scratch/preview.json") &&
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --check-preview "$stage" "$scratch/validate.json" "$scratch/preview.json"
)
```

Expect both previews to match the three staged files. Neither command
uploads or deploys code. Stop on any failure. The shell refuses to replace
an existing preview. Start with a fresh stage if you need another build.

To check whether one run fits your budget, set a limit in microdollars. This
example uses 10,000, or one US cent. For the synthetic forecast with no
target set, CLI 0.2.0 estimated zero extra cost to deploy and a hold of
9,000 microdollars for one run. The 90 reserved seconds include overhead.
The check fails if the saved estimates disagree or the hold exceeds your
limit. Review the job settings before going further. These estimates can go
stale. The check reads local files only. It sets no spending cap and
approves no run.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --check-preview "$stage" "$scratch/validate.json" "$scratch/preview.json" --max-credit-micro-usd 10000
```

[Check the input and result](https://github.com/primitivesystemsdev/examples/blob/main/examples/bring-a-job/README.md#check-the-input-and-result) before considering deployment.

### Stage a job that takes over 30 seconds

Start with a request that already succeeded locally and meets the
[staging requirements](#take-a-finished-calculation-to-a-serverless-app).
This example allows 120 seconds and one attempt. It prepares a job for a
development project, never the free trial. It needs no account or key and
uploads nothing. Use synthetic data.

`--timeout-seconds` takes a whole number from 30 to 3600. Use digits only,
with no leading zero. Above 30, pass the same value to all three commands.
Without the flag, the limit stays at 30 seconds and existing stages work as
before. To change the limit, stage again in a fresh path.

Start in your app root. For `first-job-v2/`, add `--name v2` before
`--timeout-seconds` on the staging line only. The command as written
selects `first-job/`. Replace `report-1` with your completed ID.

```sh
scratch=$(mktemp -d "${TMPDIR:-/tmp}/bring-job.XXXXXXXX") &&
stage="$scratch/review" &&
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --stage-job report-1 measure "$stage" --timeout-seconds 120 < sample.json &&
cat "$stage/jobs/"*
```

**Stop here and read all three files.** Check that `jobs/measure.json` shows
120 seconds and one attempt. The next command runs the calculation again with
your permissions. Continue in the same shell only if you trust every line.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --compare-job "$stage" --timeout-seconds 120 < sample.json
```

Expect `{"mode":"local","matchesSavedResult":true,"job":"measure"}`.
Stop on any error.

For the build, use Node 24.24+ on 24.x and the
[verified CLI 0.2.0](https://primitivesystems.dev/docs/install). Replace the
`cli` path. Get permission to download esbuild and its platform binary.

```sh
(
cli="/absolute/path/to/node_modules/.bin/primitivectl"
umask 077
set -C
[ -x "$cli" ] || { echo "Set cli to your verified primitivectl path." >&2; exit 1; }
[ -n "$scratch" ] && [ "$stage" = "$scratch/review" ] && [ -f "$stage/comparison.json" ] ||
  { echo "Use the same shell as the stage and comparison." >&2; exit 1; }
npm install --prefix "$stage" --workspaces=false --ignore-scripts --include=optional --no-save --package-lock=false esbuild@0.28.2 &&
(cd "$stage" && "$cli" validate jobs/measure.ts --json > "$scratch/validate.json") &&
(cd "$stage" && "$cli" deploy --dry-run jobs/measure.ts --json > "$scratch/preview.json") &&
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --check-preview "$stage" "$scratch/validate.json" "$scratch/preview.json" --timeout-seconds 120 --max-credit-micro-usd 18000
)
```

Above 30 seconds, `--check-preview` requires both flags in this order. At price
revision `usage-usd-1`, the offline estimate for one run is 180 reserved seconds
and 18,000 micro-USD. A limit below the estimate fails the check.

Stop after the check. It reads saved files only. It sets no spending cap and
approves no deployment or run. A local finish within 120 seconds does not show
that a hosted run will finish in time.

### Keep the queue on a Docker volume

By default the database lives beside the generated code. To replace a
container without keeping an old copy of its code, put **only the queue**
on a volume. Start a new project for this. Keep existing queues with
their original workers.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --init --example --separate-state
```

If setup fails, stop. For your own function, put `--separate-state` last, after
`--init --from ./src/report.ts#buildReport` and any `--name`.
The flag applies to function workers and the invoice example.

Run the invoice commands below from the directory that contains
`invoice-worker/`. Drop the `invoice-worker/` prefix for your own function, or
in a container whose working directory is the app itself.

1. Review the calculation and `invoice-worker/first-job/job.json`. Mount one
   private, persistent local volume at `invoice-worker/first-job/state/` in
   both the caller and worker on the same machine. Give the worker and app
   write access to that folder. Keep the code read-only. For a named worker,
   replace `first-job` with its generated directory throughout.
2. **Only for a new queue**, check the mount and run
   `node invoice-worker/first-job/worker.mjs prepare-state` once. Expect
   `{"status":"prepared"}`. Keep this out of image builds and startup
   scripts. Preparation refuses an existing database.
3. For the invoice example, save and pick up a request. Use separate
   processes that share the same app directory.

```sh
node invoice-worker/first-job/worker.mjs request demo-1 < invoice-worker/sample.json &&
node invoice-worker/first-job/worker.mjs work-next --id demo-1 &&
node invoice-worker/first-job/worker.mjs result demo-1
```

Expect `{"count":3,"total":250}`. On restart, skip preparation. Check
`node invoice-worker/first-job/worker.mjs summary` and the saved ID before resuming.
A missing or unprepared queue stops the command. Restore the original
volume and code if the checks fail. Never create a replacement to recover
a request.

The queue checks the entry path, export, source file digest and generated
worker name. Imported helpers and dependencies are outside that check.
Two deployments of the same function and name can look identical. Keep a
different volume for each environment. Leave `**/*.sqlite*` out of build
contexts. Keep older workers away from this volume. They can silently use
a different database beside their code.

### Run one approved job with a deadline

An older request is waiting for a fix, but you need today's report.
With a worker generated by 0.21.0 or later you can check the original
file and give just that report 20 minutes, including startup.

On macOS or Linux, stop the worker loop. Use the original directory
and disk. Check that nobody is already running the job. Only proceed
if you approved this calculation, and `sample.json` is the exact file
used to save `report-1`.

```sh
node first-job/worker.mjs work-checked report-1 --timeout-ms 1200000 < sample.json
```

A different ID's job stays in the queue. A mismatch stops the command.
A completed match returns its saved receipt. For a pending match, the
worker starts one child with an empty environment and your local
permissions. The child checks the request again before it runs your code.
Use a quiet, repeatable function that starts no other processes.

The limit is 1 to 3,600,000 milliseconds. Without the flag there is no
time limit. Ctrl-C lets the active child finish within the limit.
At the deadline the worker tries to stop its direct child.

A timeout can race a successful save. After a timeout, other error or lost
reply, check the same ID and unchanged file before doing anything else.
This check doesn't run the calculation.

```sh
node first-job/worker.mjs confirm report-1 < sample.json
```

- **`succeeded`** means the answer was saved. Read it with
  `node first-job/worker.mjs result-checked report-1 < sample.json`.
- **`pending`** means no answer was saved when you checked. It can't tell you
  whether an earlier worker is still running. Make sure that worker and its
  child process have stopped, then run `confirm` again. If it's still pending,
  decide whether to approve another attempt.
- **`conflict`** means the input or job definition differs. Stop, even though
  the exit code is 0.
- **An error or no status** leaves the outcome unknown. Stop and check that
  you have the original directory and disk.

Avoid automatic retries. Keep the database in every case.

If your worker was generated by 0.17.0 through 0.20.x, the only timed
option for one job is `work-next --id`. It selects by ID alone.
Use `confirm` first. Only continue with a matching pending request
that you approved, with all other workers stopped.

```sh
node first-job/worker.mjs work-next --id report-1 --timeout-ms 1200000
```

Check the original ID and input with `confirm` after a lost reply.
On a worker older than 0.20.0, use `result report-1` only after you
confirm a match and a saved success.

### Leave the worker running

On a laptop or VPS with persistent disk, start a single foreground worker
for this directory. Use macOS or Linux. The same command works for a
named worker if you replace `first-job` with its directory name.

```sh
node first-job/worker.mjs serve --timeout-ms 1200000
```

Submit another request from your app or a second terminal. The loop
runs one `work-next` at a time. When idle it waits up to ten seconds.
Each call gets an empty environment and the same local permissions.
Use a quiet function that starts no other processes.

The time limit includes startup. It defaults to 30 seconds per call.
The example allows 20 minutes for a 15-minute calculation. Set your
limit above the time you measure, up to an hour. Press Ctrl-C or send SIGTERM to finish the
current call within its limit and stop. A timeout kills the direct child.
An error or timeout stops the loop. Before restarting, check the waiting
IDs and your own request.

```sh
node first-job/worker.mjs pending
node first-job/worker.mjs status report-1
```

If it succeeded, read the saved answer with `node first-job/worker.mjs result report-1`.
A restart runs the oldest pending ID first. On a VPS, supervise the loop
separately from the web app. Both processes need the same private directory.

For the next example, stop the loop before picking up work by hand.

### Queue a request from Node.js

The generated `first-job/client.mjs` includes TypeScript declarations.
Save this as `queue.mjs` beside `sample.json`.

```js
import { readFile } from "node:fs/promises";
import { requestJob } from "./first-job/client.mjs";

const input = await readFile(new URL("./sample.json", import.meta.url));
const reply = await requestJob("report-2", input);
console.log(JSON.stringify(reply));
if (!reply.ok) process.exitCode = 1;
```

Each call starts a short Node process on the same machine. Use `work-next`
to run the calculation. Keep the original ID and input bytes. An `unknown`
outcome can mean the request was saved before the reply was lost or that
another request already uses this ID. [Check the original bytes](#did-my-request-save)
before retrying. A lookup by ID alone cannot do that. `not_started` means the helper
rejected the arguments before starting Node.

For a distinct conflict reply, use `requestJobChecked` in place of `requestJob`.
It adds one outcome, `{ ok: false, outcome: "conflict" }`, for an ID saved with
different input bytes or a different job definition. Even whitespace matters.
Keep the generated worker and client together. If the reply is `unknown`, the
save or a conflict may have gone unconfirmed.

A receipt from `requestJob` confirms that the request was saved. An HTTP
handler can reply then without waiting for the result. Store the ID and its
owner in your app before queueing. On a later GET, authorize the caller and
look up that ID. A receipt does not grant access. Save this as
`read-result.mjs` beside `queue.mjs`.

```js
import { readJobStatus, readJobResult } from "./first-job/client.mjs";

// In a GET handler, use the ID your app stored for the authorized caller.
const status = await readJobStatus("report-2");
const reply = status.ok && status.receipt.status === "succeeded"
  ? await readJobResult(status.receipt)
  : status;
console.log(JSON.stringify(reply));
if (!reply.ok) process.exitCode = 1;
```

Run these commands together. The second `queue.mjs` call checks that the
same input still matches the saved request. If either submission fails,
stop. Reading by ID alone could return an earlier result.

```sh
node queue.mjs &&
node first-job/worker.mjs work-next --id report-2 &&
node queue.mjs &&
node read-result.mjs
```

For new input, change `report-2` in both scripts and the worker command.
`readJobResult` checks the saved JSON against a succeeded receipt's byte count
and SHA-256. Check the shape of `value` before using it. Only newly generated
workers include this helper.

### Did my request save?

Suppose the app shuts down after sending `report-2` and you lose the reply.
With a function or invoice worker generated by 0.11.0 or later, you can
compare the ID, original input bytes and job definition without saving
another request or running the calculation.

```sh
node first-job/worker.mjs confirm report-2 < sample.json
```

Look at the JSON `status`. Only `pending` or `succeeded` confirms a match.
A `conflict` also exits with code 0. Stop there. The saved bytes or job
definition differ. A failed command leaves the outcome unknown.

For a shell script, workers generated with 0.20.0 or later can check the
input in the command that picks up the job or reads the result. Keep the
original worker directory and disk with the ID and exact input file. Two
queues can hold the same ID and bytes for different calculations.

```sh
node first-job/worker.mjs work-checked report-2 < sample.json &&
node first-job/worker.mjs result-checked report-2 < sample.json
```

`work-checked` runs only that pending request. If it already finished, you
get its receipt without running the function again. `result-checked` only
reads and prints the saved JSON. Both stop with a nonzero exit on a missing
request, different input or changed job definition. A pending result also
exits nonzero. Check `confirm` before deciding what to do next. Updating the
CLI leaves existing workers unchanged.

From Node, authorize the caller first and use the original, unchanged input
from the same private queue. Even an extra newline matters.

```js
import { readFile } from "node:fs/promises";
import { readJobStatusChecked } from "./first-job/client.mjs";

const bytes = await readFile(new URL("./sample.json", import.meta.url));
const reply = await readJobStatusChecked("report-2", bytes);
if (reply.ok) console.log(reply.receipt);
else {
  console.error(reply.outcome);
  process.exitCode = 1;
}
```

An `unknown` outcome includes a missing request or an unavailable database.
Restore the original queue before deciding whether to submit again.
Submitting to an empty replacement queue can create a second job.

### How many jobs are left?

Workers generated by 0.9.0 or later include `summary`. For your own function,
run this from the app directory after saving a request.

```sh
node first-job/worker.mjs summary
```

For the invoice example, run `node invoice-worker/first-job/worker.mjs summary`
from the directory that contains `invoice-worker/`.

With one new request, expect `{"pending":1,"completed":0}`. Once its
answer is saved, expect `{"pending":0,"completed":1}`. For the CSV example,
run `node worker.mjs summary` inside `first-export/` instead.

This counts the whole queue in one read without listing IDs. A running
job or a failed calculation still counts as pending until an answer is
saved. If the command fails, the counts are unknown. To check one job,
keep its original receipt. If a function worker lost the reply,
[check the original input](#did-my-request-save).

Reinstalling the CLI leaves previously generated workers unchanged.

### If a report keeps failing

If your function calls `process.exit(0)` before returning a result,
workers generated by 0.9.0 or later exit with an error. Earlier workers could exit successfully
without saving an answer. Check `status` for the original ID before you
act on the result. Return a JSON value even for an empty report.

A request can contain valid JSON and still have the wrong fields. Use
`node first-job/worker.mjs pending` to list up to 20 waiting IDs in order.
If `more` is true, replace `LAST_ID` in
`node first-job/worker.mjs pending --after LAST_ID` with the last ID on the page.
The ID still works after that request finishes. To process a later report, use its ID.

```sh
node first-job/worker.mjs work-next --id report-2
```

The earlier request keeps its place. Plain `work-next` tries the oldest
pending request. A finished ID returns its receipt without running again.
Keep request IDs free of personal data. These commands are for function
workers created with version 0.3.0 or later.

### When you edit your function

Each worker records the entry file it reviewed at setup. Starting with
0.4.0, a changed or missing entry stops the worker from saving a new ID.
A matching retry can still return a saved receipt. If the Node client
reports `unknown`, use `confirm` with the original ID and bytes on 0.11.0+
to see the error without submitting again. Check pending IDs before switching. To finish old work,
restore the code and dependencies it used.

For a second function or a revised report, review the code and use an
unused name. This example creates `first-job-v2` beside `first-job` with
the default storage layout. For a mounted queue, append `--separate-state`
to the installer command and [prepare a new volume](#keep-the-queue-on-a-docker-volume)
before requesting work. Keep the earlier volume for the original worker.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --init --from ./src/report.ts#buildReport --name v2 &&
node first-job-v2/worker.mjs request report-3 < sample.json &&
node first-job-v2/worker.mjs work-next --id report-3 &&
node first-job-v2/worker.mjs result report-3
```

Read new receipts through `./first-job-v2/client.mjs`. IDs and results
belong to their own directory. Keep reading earlier requests through the
original client. Installing a newer CLI leaves existing workers as they
were. The file check covers only the entry, so review imports separately.

## Try the packaged guide with TanStack Intent

[TanStack Intent](https://tanstack.com/intent/latest/docs/overview) looks for installed packages. Running the worker once with `npx`
doesn't install it in your project. To try the guide without changing an
existing app, start outside any workspace. Get permission to download and run First Worker and Intent from npm.
Use a new private directory. Stop on any error.

```sh
mkdir -m 700 first-worker-trial &&
cd first-worker-trial &&
printf '%s\n' '{"private":true,"intent":{"skills":["@primitivesystemsdev/first-worker#primitive-local-forecast"]}}' > package.json &&
npm install --prefix . --ignore-scripts --no-save --package-lock=false @primitivesystemsdev/first-worker@0.34.0
```

From `first-worker-trial/`, list the permitted skills, then print the guide
for review. These commands don't start a worker or configure an agent.

```sh
npx --workspaces=false --ignore-scripts --yes @tanstack/intent@0.5.7 list --json &&
npx --workspaces=false --ignore-scripts --yes @tanstack/intent@0.5.7 load '@primitivesystemsdev/first-worker#primitive-local-forecast'
```

If you already installed this package in an app, follow your project's
skill permissions. Other tools that sync skills from dependencies may also
discover this guide. The [local HTTP demo](#return-202-for-your-own-function)
works without Intent.

## Will my job input keep the same values?

Pipe the original JSON into the offline checker before a parser can round
numbers or merge fields. Use synthetic data. To reuse the pinned package,
run these commands in a Bash or Zsh terminal.

```sh
printf '%s' '{"orderId":9007199254740993}' | npm exec --ignore-scripts --yes --package=@primitivesystemsdev/first-worker@0.34.0 -- primitive-first-worker --check-input
printf '%s' '{"orderId":"9007199254740993"}' | npm exec --ignore-scripts --yes --package=@primitivesystemsdev/first-worker@0.34.0 -- primitive-first-worker --check-input
```

The first exits 1 with a `number` error. The second exits 0 with byte
counts. Use strings for exact IDs when your job schema accepts them. For
money, consider integer cents within JavaScript's safe range. This check
also rejects unsafe integers that happen to round-trip, duplicate keys
and decimals that change during JSON serialization.

Supply one UTF-8 JSON value. Both the original and reserialized input must
fit in 262144 bytes. The command prints no sample values, accepts no file
path and never saves or submits the data. Check your job schema separately.

## Keep a worker

From the directory where you want to create a new `first-export` folder, run

```sh
npm exec --workspaces=false --ignore-scripts --package=@primitivesystemsdev/first-worker@0.34.0 -- primitive-first-worker --init &&
cd first-export &&
node --test worker.test.mjs &&
node worker.mjs request november 2026-11 &&
node worker.mjs work november &&
node worker.mjs status november
```

The starter refuses to replace an existing directory. Each worker invocation
handles at most one request. The result stays in `first-export.sqlite` after
the process exits. Keep that database private. An email or a charge would need
its own duplicate protection.

### Save the finished CSV

After the status is `succeeded`, run this from the same `first-export/`
directory on macOS or Linux with local hard link support.

```sh
node save-csv.mjs november 2026-11 november.csv
```

Expect `saved`, 100,000 rows and 2,377,880 bytes. The command checks the
month, byte count and SHA-256 before creating a private file. If the job
is pending, you can use that filename once it finishes. If a file already
exists, choose another name. The command never runs a job.

The generated README includes an optional TypeScript comparison with the
Primitive SDK.

## Without a persistent host

To prepare your own code, [stage a finished calculation](#take-a-finished-calculation-to-a-serverless-app)
on your machine first.

To evaluate managed execution, you can [review and run one hosted sample](https://github.com/primitivesystemsdev/examples/blob/main/docs/hosted-export.md#try-the-export-without-cloning-the-repo).
It needs network access and runs a fixed synthetic export. It does not
upload, run or test your code.

Only the explicit `--run-free-sample` flag sends a job to
Primitive from this CLI. It uses 200 synthetic rows and shared trial capacity.
Get approval before using that flag. Allow a few minutes. The command reports
progress on stderr when it connects to a terminal. Read the final JSON from
stdout. If the reply is lost, stop. Starting another trial can create a second job.

Want to keep the verified CSV? Get permission to save a file and append
`--save-csv report.csv` to that same launch. Use a new filename in an empty
private directory on macOS or Linux with local hard links. The client requests
trial deletion and confirms token revocation before saving. The JSON confirms
the hosted check. Wait for exit code 0 and the save confirmation on stderr
before opening the file.

If a file already exists, the CLI leaves it alone. If you lose the reply or
the save fails, [check the original attempt](https://github.com/primitivesystemsdev/examples/blob/main/docs/hosted-export.md#keep-the-csv-or-recover-a-lost-reply).
Keep the receipt and avoid running the trial again.

[How to choose a worker](https://github.com/primitivesystemsdev/examples/blob/main/docs/first-worker.md)

## Where should a 90-second report run?

Your request times out after 10 seconds, and the user should still get the
report after closing the tab. Save the request and its owner before replying.
A separate worker finishes the report. Start with an app and worker that share a private,
persistent disk and have no queue yet.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --where --demo
```

Look for `"path":"local_worker"`. The JSON also has a `reason`, a `nextCheck`
to try and a `guide` link. To see it work,
[save a forecast and read it after the process exits](#return-202-for-your-own-function).

If the app and worker can't share a disk, change `sharedPrivateDisk` to `false`.

```sh
printf '%s' '{"existingQueueMeetsDeadline":false,"mayRunInRequest":false,"mayRunInBrowser":false,"sharedPrivateDisk":false,"calculation":"standalone_typescript","jobSize":"small","data":"non_sensitive"}' |
  npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --where
```

Now look for `"path":"compare_hosted"`. It suggests comparing a hosted job with
a worker that polls your database. First,
[run the stock forecast on your machine](#forecast-stock-for-a-serverless-app).

Keep an existing queue if it meets the deadline. Set `mayRunInRequest` to
`true` only if the work fits the request budget and can stop with the request.
Use `mayRunInBrowser` only if the code and data are safe to share with the
user and the job can stop when the tab closes.

Keep all seven keys, once each, in a single
UTF-8 JSON object of up to 4096 bytes with no BOM.

- **`standalone_typescript`** means JSON in and JSON out, with no network calls,
  files, native dependencies or side effects. Otherwise use `other`.
- **`small`** means input up to 256 KiB including its wrapper, a result up to
  64 KiB and comfortably under an hour per attempt. Otherwise use `large`, or
  `unknown` if you haven't measured.
- **`data`** covers both input and result. Use `sensitive` if either is, or
  `unknown` if you aren't sure. In the second example, both lead to
  `database_queue`. Save the request and its owner in your own database.

Use only these seven answers. Leave out code and customer data. npm may download the CLI.
The check itself runs offline. It doesn't inspect your project, save your
answers or submit a job, so the suggestion is only as good as your answers.
You can also [change the answers in a browser](https://primitivesystemsdev.github.io/examples/where/#report).

## Choose a worker in OpenCode

Your export takes 90 seconds and the request times out in 10. Does it need
a queue? The optional [OpenCode V2 plugin](https://opencode.ai/docs/plugins/)
can help you decide before you write a worker.

Review [the server code](https://github.com/primitivesystemsdev/examples/blob/a0e4069a3819079f9fa28e6d6d75e8b6c142ba21/opencode/job-input/index.js)
and the package before installing it in a trusted project. In the project's
`opencode.json`, add this source to `plugins`. Keep unrelated settings.
If you already use the Git source or a local copy, replace it so there's
only one copy of `primitive-job-input`.

```json
{
  "plugins": ["@primitivesystemsdev/first-worker@0.34.0"]
}
```

OpenCode downloads the package. Open the project, check `opencode plugin list`
for `primitive-job-input`, then try this prompt.

```text
Call primitive_choose_worker once with these facts.
{
  "existingQueueMeetsDeadline": false,
  "mayRunInRequest": false,
  "mayRunInBrowser": false,
  "sharedPrivateDisk": true,
  "calculation": "other",
  "jobSize": "unknown",
  "data": "sensitive"
}
Show the JSON and stop. Don't open files, run commands or start a job.
```

Expect `local_worker`. Both processes can write to the same private,
persistent disk on one machine. Change only `existingQueueMeetsDeadline`
to `true` and expect `existing_queue`. Keep that queue.

The chooser uses only those answers. Send labels, never report data.
OpenCode and your model provider may see the conversation.
A separate tool, [`primitive_check_job_input`](https://github.com/primitivesystemsdev/examples/blob/704d9c507d7913381b5ef00e3c59f5cf3e22d6ea/docs/check-job-input.md#check-a-sample-in-opencode),
checks one sample file through OpenCode's read permission. Neither tool
starts a job. Remove the entry to uninstall the plugin. The CLI never changes
your OpenCode settings.

## How many workers do I need?

Six reports arrive in ten seconds. Each customer wants a result within a
minute of asking. Compare one through four concurrent jobs.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.34.0 --size 60000 4 --demo
```

Look for `"firstOnTimeSlots":3`. At two slots one customer waits 62 seconds
for the result. At three, the slowest result arrives in 45 seconds.

[Use your own timings](https://github.com/primitivesystemsdev/examples/blob/main/docs/how-many-background-workers.md)
to measure the effect of queueing. The replay runs offline after installation.
It assumes each slot can do the same work at the same speed. The command
leaves your worker alone. Keep one worker per local starter queue.
