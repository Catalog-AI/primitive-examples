# Run your TypeScript function after the caller exits

The [app](app.mjs) calls [buildReport](src/report.ts) to find the 95th percentile
of 20 request durations. The slowest request took 2,140 ms. The 19th sorted
value gives a nearest-rank p95 of **260 ms**, and two requests exceeded 200 ms.
Keep the direct call for this small input. Try the worker to see how a slower
report could finish after the caller exits.

**Want to run it without an app?** [Download the report worker](quick-report.md) and finish the sample from a fresh terminal. You only need Node.js to run it.

**Using GitHub CLI?** With [extension v1.5.0 through v1.6.0](../../docs/first-worker.md#try-your-function-before-setup), try the report from this directory before creating `first-job/`. This runs [src/report.ts](src/report.ts) with your local permissions, so read the file first.

```sh
gh first-worker try './src/report.ts#buildReport' < sample.json
```

Expect `succeeded`, `p95Ms` of 260 and `overBudget` of 2. The command removes its temporary queue before printing the result. To save requests you can return to, [keep a local worker](#keep-a-local-worker).

If an agent starts the report, these examples run without a model or API key.

- [AgentOS](../agentos-forecast/README.md) checks the same stock forecast from a fresh tool call. The owner and plan revision identify the request.
- [LangGraph.js](langgraph/README.md) pauses for approval and records the exact input. Reopen the graph after a lost reply and check the same request.
- [Strands](strands/README.md) gives the next process a read-only tool. Check the result without giving it permission to submit.

Use Node 24.24 or later on the 24.x line. From `examples/own-function` in this
checkout, run the app and test a temporary copy. No install or account is needed.

```sh
node app.mjs < sample.json
node --test worker.test.mjs
```

## Choose how to run the worker

For a first run, [try the three-invoice example](../../docs/first-worker.md#start-without-a-function) with Node and SQLite. If you already use one of these tools, pick the job you want it to do. Keep one worker per queue.

| What you need | How to run it |
| --- | --- |
| Move your own calculation off a serverless route | [Build a job from a completed request](../bring-a-job/README.md) and check it locally before uploading code. |
| Finish a report while your server is offline | [Review and run one hosted job](#run-the-same-report-on-primitive) from a saved local request. |
| Save a report and stop the dev server | [Svelte CLI add-on](sv/README.md) adds a page to a new SvelteKit app so you can check the result after restarting. |
| See when a result is saved on your Mac | [Watch one ID in xbar](xbar/README.md) and verify it in the terminal. |
| Check what got saved when the editor closed | [VS Code tasks or Neovim with Overseer](editor/README.md) compare the file on disk with one saved ID before running it. |
| Choose between apps with the same request ID | [Zed tasks](zed/README.md) select the invoice project by its open report file. |
| Check a retry after the report code is gone | [IntelliJ IDEA or a connected coding agent](jetbrains/README.md) runs the invoice in a temporary queue. |
| Stop before printing an old result if submission fails | [Process Compose](process-compose/README.md) waits for each step to exit successfully. |
| Start a worker with one app in a monorepo | [Turborepo](turbo/README.md) starts both tasks on demand. The ordinary `dev` command stays the same. |
| Pick up one waiting job every five seconds | [Bree](bree/README.md) starts the generated worker in a thread. |
| Keep a worker running from the command line | [The built-in loop](#keep-a-worker-running-in-a-terminal) picks up all waiting requests, oldest first. |

## Install the report in an existing app

If your app already stores the approved input, [serve the report with `report-route.mjs`](INSTALL.md#serve-an-approved-report).
If it must save input sent by the caller, [bind `requests.mts` to your own queue](INSTALL.md#connect-your-app).
One install adds both handlers, the worker and the result reader.

From the root of an existing TypeScript app with `tsconfig.json`, review the
[16 files](https://github.com/primitivesystemsdev/examples/blob/5eb15900db0d14980766a952b66b09d19c23de8a/registry.json) and [instructions](https://github.com/primitivesystemsdev/examples/blob/5eb15900db0d14980766a952b66b09d19c23de8a/examples/own-function/INSTALL.md) first.
Use Node 24.24+ on 24.x, npm 11 and Bash or Zsh. Keep the directory private.

```sh
mkdir -m 700 report-worker &&
npx --workspaces=false --ignore-scripts --yes shadcn@4.24.1 add primitivesystemsdev/examples/report-worker#5eb15900db0d14980766a952b66b09d19c23de8a --yes
```

The [GitHub installer](https://ui.shadcn.com/docs/registry/github) uses
the commit after `#`. The [shadcn MCP alias](../../docs/shadcn.md) for 1.2.0
installs the same files. If the directory exists or setup stops partway
through, inspect it before continuing. Do not overwrite app files or saved requests.

Before editing the installed files, run this check from the app root.

```sh
node report-worker/check-approved.mjs
```

It copies named source files into a private temporary directory. With a fake
lookup, it checks a lost POST reply, rechecks the owner and has a worker pick up
one specific job. Expect a 64-byte latency report with `p95Ms` of 260.
It leaves your installed queues untouched.

If a POST reply gets lost in your app, the next step depends on the handler.

- With `report-route.mjs`, your server holds the input snapshot. Send only GET.
  The server looks up the same job and checks its stored bytes without creating work.
- With `requests.mts`, the browser supplies the input. POST the exact original
  bytes to `/reports/:id/confirm` as the same user. Only 200 confirms the save.
  [GET cannot confirm the input](#lost-the-save-reply).

Need two jobs in the same app? [Add a second route and queue](INSTALL.md#add-a-second-job-without-replacing-the-first).
A request to `/percentiles/test-1` can finish while `/reports/test-1` stays
pending. Each handler checks the signed-in user before serving a result.
If you already installed the handler, compare your copy of
[`requests.mts`](requests.mts) before updating it. Keep your queues in place.

To try the sample, run these commands one at a time from the app root.
The queue lives inside `report-worker/`. You can close the terminal between steps.

```sh
node report-worker/report-demo.mjs request
```

Lost the reply? Skip `request`. In 1.2.0, run this from the same app with
the original `sample.json` bytes. It checks the saved job without submitting one.

```sh
node report-worker/report-demo.mjs confirm
```

If the check fails, stop and inspect the original folder, database and input.
Releases 1.0.0 and 1.1.0 lack the sample's `confirm` command. If you lose a
reply on either version, keep the queue and stop before submitting again.

Run the worker only if the report is pending.

```sh
node report-worker/report-demo.mjs work
```

Once the report is finished, run the download directly.

```sh
node report-worker/report-demo.mjs download
```

Expect a 64-byte JSON report with a p95 of 260 ms. The demo runs the
request handler in process. It starts no server and targets only the sample
ID.
Keep the SQLite file on this machine and out of source control.

## Keep a local worker

Start in the same directory with no `first-job/`. Initialization creates that
directory without running your function or editing the caller. This example
uses an ESM export and TypeScript syntax Node can strip. Review the generated
worker and use only trusted code. It runs with your local permissions.

```sh
node ../first-worker.mjs --init --from ./src/report.ts#buildReport
```

Review `first-job/job.json`, the entry and its imports. With permission,
run the check in the worker environment. Top-level code runs with your
permissions. The check imports the report without calling it.

```sh
node first-job/worker.mjs check-module
```

Stop unless it exits 0 with `{"status":"loaded"}`. If the app can load
the file but Node can't, [check its imports](../../docs/first-worker.md#what-if-the-app-loads-the-module-but-node-cant).

```sh
node first-job/worker.mjs request sample-1 < sample.json
```

The request prints a `pending` receipt and exits. Open a new terminal in
the same directory. Start a worker to pick up one request without its ID.

```sh
node first-job/worker.mjs work-next &&
node first-job/worker.mjs status sample-1 &&
node first-job/worker.mjs result sample-1
```

Expect `succeeded` and the same JSON as the direct call.

```json
{"region":"São Paulo","requests":20,"p95Ms":260,"overBudget":2}
```

The receipt covers 64 UTF-8 bytes. Its SHA-256 excludes the final newline
printed by `result`. The test computes both from the direct call.

```sh
node first-job/worker.mjs request sample-1 < sample.json &&
node first-job/worker.mjs work-next
```

The same ID and identical input bytes return the saved receipt. Expect `idle`
on the last line. The test also checks that changing the budget under the
same ID fails and leaves the original result intact.

Keep `first-job/requests.sqlite` private and use non-sensitive JSON within
256 KiB each way. A crash or a competing worker can cause a calculation to
run again. Use a pure function and keep the code unchanged while work is pending.

## Keep a worker running in a terminal

The optional [serve.mjs](serve.mjs) picks up requests even after the app
exits. Use macOS or Linux with Node 24.24+ on 24.x. After the queue above
reports `idle`, start the loop from `examples/own-function`.

```sh
node serve.mjs
```

From a second terminal in the same directory, save a new request.

```sh
node first-job/worker.mjs request foreground-1 < sample.json
```

After `Completed 1.` appears in the first terminal, read the result in the second.

```sh
node first-job/worker.mjs result foreground-1
```

With first-worker 0.5.0, run `node first-job/worker.mjs serve` in your
app. A named queue uses `node first-job-v2/worker.mjs serve`. For a queue
created by 0.4.0, copy [serve.mjs](serve.mjs) beside the generated
directory and use `node serve.mjs` or `node serve.mjs --name v2`.
Use one loop per queue. Two loops can repeat the calculation.

Each `work-next` call runs in a fresh process with `env: {}`. Starting
the loop can create an empty `requests.sqlite` in the selected directory.
After an empty check the loop waits 1, 2, 4, 8, then 10 seconds between
checks. A completion resets the delay and starts the next check immediately.
A busy worker finishes its current call before checking again.

- **To stop**, press Ctrl-C or send SIGTERM. An idle wait ends immediately.
  An active call keeps its original limit, including startup. The default is
  30 seconds. Use `--timeout-ms 120000` for two minutes. The maximum is an hour.
- **On error, timeout or unexpected output**, the loop exits with code 1
  without retrying. A result may already be saved. Check `status` with
  your ID and run the `pending` command it prints before restarting.
  A persistently failing first request blocks later work.
- **To resume**, start the same command again. The oldest pending request
  goes first. On a Linux VPS, choose [systemd](systemd/README.md) or, if you already use it, [PM2](pm2/README.md).

Use a trusted, quiet function that starts no other processes. At the limit
the loop sends SIGKILL to its direct child and waits for it to close. Forcibly
killing the loop itself can leave that child running. Use non-sensitive queue
labels. To test with temporary queues, run `node --test serve.test.mjs`.

### Finish selected requests after a failure

Stop all workers on this queue. Check the failed ID and approve only jobs
that can finish out of order. For one request, run
`node first-job/worker.mjs work-next --id good-2`. With a function worker generated
by 0.17.0 or later, [set a time limit for that ID](../../docs/first-worker.md#run-a-15-minute-calculation)
on macOS or Linux. An error can follow a successful write, so read the
original status before retrying.

For several, copy [after-failure.mjs](after-failure.mjs) beside `first-job/`.
From that directory, list up to 19 IDs behind the first pending request.
The list shows no inputs. Check each ID in your app before choosing it.

```sh
node after-failure.mjs bad-1
```

Pass only approved IDs in the order shown. You can leave gaps.

```sh
node after-failure.mjs bad-1 --run good-2 good-4
```

Each call uses an empty environment and a 30-second deadline. On error,
check the named ID’s status before retrying. List again if `more` was true.
The helper leaves `bad-1` pending. Starting the loop again will retry it.

## Serve a report from a Node app

[requests.mts](requests.mts) handles Web `Request` objects. Pass the stable
user ID from your server's session check as its second argument. Two users
can both request `november` without sharing a job.

| Request | Response |
| --- | --- |
| `POST /reports/november` with the bytes in `sample.json` | 202 after the save, or 200 if the same request already finished |
| `POST /reports/november/confirm` with the original bytes | 200 with `pending` or `succeeded` if they match. Never saves a job. |
| `GET /reports/november` | 202 while waiting, then 200 with the status |
| `GET /reports/november/result` | 202 while waiting, then a 64-byte JSON attachment |

Try it from this directory. The tests create fresh workers in temporary
folders and run a separate process to finish each report. They simulate a
lost response and request the file as two different users.

```sh
node --test requests.test.mjs result.test.mjs
```

In an npm workspace, start in the package that owns `src/report.ts`.
[Generate the worker](../../docs/first-worker.md#save-and-finish-one-request)
there. Put [requests.mts](requests.mts) and [result.mts](result.mts) beside
`first-job/` and import `handleReportRequest` from `./requests.mts`.
Pass an unread Web `Request` and the verified owner on every route. Set
request deadlines and rate limits. For a different input format,
[bind your own validator](INSTALL.md#connect-your-app).

Run `node first-job/worker.mjs serve` separately on the same machine and
private persistent disk. Only the worker loads the calculation. The
[reader](result.mts) checks the file against the owner's saved receipt.

### Lost the save reply?

Keep the exact bytes, including whitespace. After a timeout or `save_unknown`,
POST those bytes as `application/json` to `/reports/november/confirm` as the
same owner. A 200 confirms the save. Poll the returned `Location` while
pending, then append `/result` to download the report. GET alone cannot
confirm the input.

- **409 `id_conflict`** on either POST means the input or job definition differs.
  Stop. Use a new ID only for new work.
- **503 `status_unavailable`** leaves the save uncertain. The request could be
  missing or unreadable. Check the original queue and owner before trying again.

The [direct GitHub install](#install-the-report-in-an-existing-app) and
registry releases 1.1.0 and 1.2.0 include this HTTP route. The 1.0.0
registry item lacks it and can return 404.
The current handler needs `readJobStatusChecked` (worker 0.11.0+) to
confirm. Keep older queues intact. Repeating the original submission can
create a missing job. Do that only if still approved.

## When the input already lives on your server

A customer clicks **Run report** and closes the tab before the server replies. If your app already stores the approved input, it can check that exact request on the next visit. The browser can discard the data. For uploads, use the [client upload example](#serve-a-report-from-a-node-app).

Run the [server lookup test](report-route.test.mjs) from this directory in the examples checkout on Node 24.24+ on 24.x or 26.15.1+ on 26.x. It creates a real temporary worker, discards the first HTTP response and finishes the approved calculation. It also changes access while a result is being read.

```sh
node --test report-route.test.mjs
```

For the sample latency report, [generate the worker](../../docs/first-worker.md#save-and-finish-one-request) in the app package. Place [report-route.mjs](report-route.mjs) next to the generated `first-job/` directory, outside the frontend bundle. In your existing server route, pass an unread Web `Request` to the handler.

```js
import { createReportHandler } from './report-route.mjs';

// Route both GET and POST for one report revision to this handler.
export const handleReport = createReportHandler(lookupReport);
```

Implement `lookupReport(request, action)` with your session and report store. Confirm the owner, revision and permission to `save` or `read` every time. Verify CSRF protection for saves. Return `null` to deny access. For an allowed request, return the stored pair below.

- `key` is a globally unique, opaque ID you assigned to that owner's approved revision.
- `input` is a `Uint8Array` with the original JSON bytes. Keep the whitespace. The worker compares every byte.

Send an empty POST only when the customer approves the report. On a return visit, send GET. It checks the same stored bytes without creating work. A pending request returns 202.

From the app directory, run `node first-job/worker.mjs work-next --id REPORT_KEY` with the approved key on the same private disk. Once the worker finishes, GET returns 200 and the result. The handler checks access again before showing the answer.

A 409 means the saved input or definition differs. Stop and check the original revision. For a lost reply or a 503, keep the original ID, check the mount and retry GET. A missing job and an unreadable queue can both give a 503.

Set timeouts and rate limits in the app. The input and result checks match [this report](src/report.ts). Adapt both when you change the function.

## Check a new report before saving it

`request` checks the JSON. Only `buildReport` knows which fields it needs.
If you send `durations` instead of `durationsMs`, the oldest request can keep
failing and block later reports. For this small, pure calculation, run the
app first and save the new request only if the app succeeds.

From `examples/own-function` after the worker reports `idle`, try three more
durations with a new ID.

```sh
input='{"region":"West","budgetMs":200,"durationsMs":[85,200,230]}'
printf '%s' "$input" | node app.mjs &&
  printf '%s' "$input" | node first-job/worker.mjs request sample-2 &&
  node first-job/worker.mjs work-next &&
  node first-job/worker.mjs result sample-2
```

The first and last lines should agree. Expect `p95Ms` of 230 and `overBudget`
of 1. The 200 ms request met the budget.

## Pick up several requests with just

If you use [just](https://just.systems/), try the [batch command](justfile)
with just 1.52.0. With the local worker above and no pending requests,
run these commands once from this directory in a POSIX shell.

```sh
just request sp < sample.json
printf '%s\n' '{"region":"Tokyo","budgetMs":200,"durationsMs":[35,45,270]}' | just request tokyo
just work 2 10
just status sp
just result tokyo
just work 2 10
```

`just work 2 10` gives up to two `work-next` calls a shared ten-second budget.
`just work 1 10 work 1 10` makes only one call because just combines identical
recipes in one invocation.

Expect two successes and `limit` from the first batch above. Tokyo's p95
is 270 ms. The second batch should report zero and `idle`. Reaching the call
limit leaves the rest of the queue unchecked.

On error or timeout the batch exits with a failure. The last result might
already be saved, for example if the function also printed to stdout.
Run `just status ID` for each request before trying again. A failing
calculation stays pending and can block later requests.

## Compare the same report with the TypeScript SDK

This optional check uses the [SDK job](src/latency.ts) and the original
[src/report.ts](src/report.ts). From `examples/own-function`,
install the public SDK in this directory only with npm 11. The install needs npm registry
access. The tests run offline without an account or a key.

```sh
npm install --prefix . --ignore-scripts --no-save --package-lock=false @primitivesystemsdev/sdk@0.2.2
node --test compare-job.mjs
```

Expect the direct call, the saved local worker and the SDK job to agree on all
64 bytes. [The comparison](compare-job.mjs) also checks the input limits and
cancellation before the calculation starts. The job accepts 1 to 1,000 durations
between 0 and 3,600,000 ms. The same range applies to the budget.
The job also rejects a region containing only whitespace, which the manifest
length limits alone would accept.

## Would the SDK job return the same result for a saved request?

After finishing `sample-1` and installing the SDK above, review the job and its imports. **Choose the queue that saved the request.** Two queues can have the same ID and input but different answers. Start in your app root with the original JSON file, including its final newline. If you use separate state, keep the selected worker’s original `state/` volume mounted.

For the sample in `first-job/`, expect `"queue":"first-job"`, `"matchesSavedResult":true` and 64 bytes.

```sh
node compare-saved.mjs sample-1 latency < sample.json
node --test compare-saved.check.mjs
```

For `first-job-v2/`, use the label from setup and check for `"queue":"first-job-v2"` in the match. Omitting the label always selects `first-job/`.

```sh
node compare-saved.mjs sample-1 latency --name v2 < sample.json
```

The [comparison](compare-saved.mjs) reads one request, checks the input, original function digest, saved result, manifest and SDK parser, then runs the SDK job locally once. It prints only the receipt summary and leaves queued work alone. If the results differ, check which function the SDK job imports. The [tests](compare-saved.check.mjs) also show that the local function accepts 1,001 durations while the SDK job caps them at 1,000.

For your own trusted app, copy `compare-saved.mjs` into its root. Replace `sample-1` with a completed ID and `latency` with the name of your reviewed `NAME.ts` job and `NAME.json` manifest beside the original TypeScript function. Use a pure return value, synthetic input and a parser that preserves the input. This check supports closed records with all fields required, booleans and explicitly bounded numbers, integers, strings and arrays. It has a 30-second local cap. The job runs with your filesystem permissions.

A match covers one input. Keep the worker local if it meets your deadline. If the work needs to finish while that machine is off, validate the bundle below before considering a hosted run.

## Validate the bundle offline

The CLI requires `jobs/latency.ts` and a matching [manifest](src/latency.json).
Its local source imports must stay inside `jobs/`. Copy the three adjacent
files together so `./report.ts` resolves without changing the calculation.

Use Bash or Zsh on macOS or Linux (x64 or arm64). In a separate npm project, [install and verify CLI 0.2.0](https://primitivesystems.dev/docs/install). In that project's root set
`cli="$PWD/node_modules/.bin/primitivectl"`. Return to `examples/own-function`
in the same shell. Stage the SDK and builder separately.

```sh
umask 077
stage=$(mktemp -d "${TMPDIR:-/tmp}/latency.XXXXXX") &&
printf '%s\n' '{"private":true,"type":"module"}' > "$stage/package.json" &&
mkdir "$stage/jobs" &&
cp src/report.ts src/latency.ts src/latency.json "$stage/jobs/" &&
npm install --prefix "$stage" --ignore-scripts --include=optional --no-save --package-lock=false @primitivesystemsdev/sdk@0.2.2 esbuild@0.28.2 &&
(cd "$stage" && "$cli" validate jobs/latency.ts --json > local.json && cat local.json)
```

After the npm download, `validate` builds locally without uploading anything.
Expect `mode` to be `offline` and `status` to be `preview`. Check the files
listed in the output, including `jobs/report.ts`. Ignore the validation plan ID
and suggested command. Keep `$stage` for the next step or discard it to stop here.

## Run the same report on Primitive

Need a report after your server stops? From `examples/own-function`, [complete `sample-1`](#keep-a-local-worker), [install the SDK](#compare-the-same-report-with-the-typescript-sdk), [compare the saved result](#would-the-sdk-job-return-the-same-result-for-a-saved-request) and [validate the bundle](#validate-the-bundle-offline). Keep this shell, `first-job/` and the exact `sample.json`.

```sh
node --test --test-concurrency=1 review-upload.check.mjs hosted-report.check.mjs
```

Expect 12 passes with a [simulated service](hosted-report.check.mjs). Stop here to avoid using an account. Continuing requires a **verified workspace with credit**, a development project and permission to deploy. Use synthetic data. Project readers can see run details and output.

### Review the upload

Export `JOBS_PROJECT_ID` and `JOBS_WORKSPACE_ID` from Settings. Use a fresh [CLI profile](https://primitivesystems.dev/docs/cli) with just `read,deploy`. Run one block at a time. Stop on errors.

```sh
unset JOBS_API_KEY
export JOBS_API_URL=https://primitivesystems.dev JOBS_ENVIRONMENT=development
"$cli" login --profile latency-upload --project "${JOBS_PROJECT_ID:?}" --environment development --scopes read,deploy --json
```

A pending login exits 1 as expected. Check the project, environment and scopes before approving your own code at [Connect your CLI](https://primitivesystems.dev/device). Replace `OP_ID` with the returned `operationId`. Resume only while pending. Stop on denial or expiry.

```sh
"$cli" resume OP_ID --profile latency-upload --wait 90 --json
```

After approval, save the connected identity and preview. If the records directory exists, stop and check for a previous request.

```sh
records="$HOME/latency-records"
mkdir -m 700 "$records" &&
cp "$stage/local.json" "$records/" &&
"$cli" doctor --connect --profile latency-upload --json > "$records/doctor.json" &&
(cd "$stage" && "$cli" deploy --dry-run jobs/latency.ts --profile latency-upload --json > "$records/preview.json") &&
node review-upload.mjs "$records" "${JOBS_WORKSPACE_ID:?}" "$JOBS_PROJECT_ID" "$stage"
```

Compare the target, hashes and limits. Review all four files for secrets. **Applying uploads the bundle, schema and settings and changes the default `latency` version for new requests.** Only with approval, replace `PLAN_ID` with the deployment plan printed last. Use the same stage and session within 15 minutes.

```sh
(cd "$stage" && set -C && "$cli" deploy --apply PLAN_ID --profile latency-upload --json > "${records:?}/deployed.json") &&
cat "$records/deployed.json"
```

Confirm `active`, the destination and reviewed digest. Save the version ID. If uncertain, stop and check deployment history.

### Approve one run

Open a private shell in the same directory with tracing off. Export the same workspace and project IDs. Have the workspace owner issue a development **Read and run** key in Settings. [Inject it server-side](https://primitivesystems.dev/docs/v1) as `JOBS_API_KEY`.

```sh
records="$HOME/latency-records"
node hosted-report.mjs review "$records" sample-1 < sample.json
```

Review creates no run. The approval digest covers the target, deployment records, version, local ID, input bytes, expected result and estimate. Check for 180 reserved seconds and up to $0.018 of workspace credit. **The service accepts the active version at submission.** Both version and price can change after review. Stop if you need a guaranteed version or spending cap.

With explicit approval, replace `REVIEW_SHA256` with the printed `reviewSha256`. **Submit once. This uses credit.**

```sh
node hosted-report.mjs submit "$records" sample-1 --use-credit REVIEW_SHA256 < sample.json
```

Keep `runId` and the approved digest separately. After a lost reply, try only this read. If the receipt is missing or unconfirmed, keep `$records/run/` and reconcile the original request in Runs. Never guess an ID or resubmit.

```sh
node hosted-report.mjs read "$records"
```

Repeat only the read while pending. After settlement, the [reader](hosted-report.mjs) checks the version and exact local result. Expect São Paulo, 20 requests, p95 of 260 ms and two over budget.

**Reading without SQLite?** Restore `preview.json`, `deployed.json`, `run/request.json` and `run/receipt.json` under `$HOME/latency-records` from durable storage. Keep both directories mode 700. The files include the input and idempotency key. Use the same code, SDK, workspace and project IDs, exact input and a Read key. Check ownership server-side before each read. Replace both placeholders with the independently saved run ID and digest.

```sh
records="$HOME/latency-records"
node hosted-report.mjs read "$records" RUN_ID --reviewed REVIEW_SHA256 < sample.json
```
