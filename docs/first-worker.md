# How do I add a first background worker to a web app?

A customer clicks **Export**, closes the tab and returns after a deploy. Their file should be there. Save the request and its owner before returning HTTP 202. Keep the same request ID on every retry.

**Already sent a request?** Skip setup and don't submit again. [Check the saved ID and original file](#did-my-request-save), [confirm the invoice POST](#recover-a-lost-http-reply) or [recover an older CSV](#save-a-csv-from-an-older-starter).

## Where should a 90-second report run?

Keep your existing queue if it meets the deadline. Short work can stay in the request if cancellation is safe. If a calculation blocks the event loop and can stop with the app, consider a [Node worker thread](#would-a-worker-thread-be-enough).

The request times out after 10 seconds. You have PostgreSQL but no queue or shared disk. Can you read everything up front?

Try these [seven answers](../examples/first-worker-package/README.md#where-should-a-90-second-report-run) for a small, self-contained TypeScript calculation with non-sensitive input and output. Leave out code and records. Resolve any unknowns before choosing a host.

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x, npm 11 and Bash or Zsh. npm may download the CLI on first use. The check runs locally. Read `path` and `nextCheck`.

```sh
printf '%s' '{"existingQueueMeetsDeadline":false,"mayRunInRequest":false,"mayRunInBrowser":false,"sharedPrivateDisk":false,"calculation":"standalone_typescript","jobSize":"small","data":"non_sensitive"}' |
  npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.32.0 --where
```

- **Yes.** Expect `compare_hosted`. A [worker you run](../queue-bridge/postgres/README.md) can claim requests directly from PostgreSQL. A [hosted Primitive job](#choose-where-the-job-runs) takes a JSON snapshot and runs without network access. [Compare results locally](#take-the-finished-calculation-to-a-serverless-app) on the same synthetic input before choosing.
- **No, the calculation queries live data.** Change `calculation` to `"other"` and rerun. Expect `database_queue`. In local development, save one test request, stop the app and check that a worker with database access can finish it.
- **Shared disk instead?** If both processes can write to one private directory on the same machine’s persistent disk, set `sharedPrivateDisk` to `true` and rerun. Expect `local_worker`. [Test SQLite pickup](#will-the-job-finish-if-the-customer-never-retries).

**What if a worker crashes after saving?** [Try the 100,000-row crash experiment](#try-a-worker-without-cloning-this-repository) locally. It creates no project.

**Ready to add a local worker?** Use one machine with private, persistent storage. For other setups, [choose where the worker will run](#where-will-the-worker-run).

- **No function yet.** [Save one invoice in a new folder](#start-without-a-function), close the terminal, then finish it with a separate Node process.
- **Your own function.** [Try a TypeScript export with GitHub CLI](#try-your-function-before-setup) in a temporary queue. To keep a worker, use [TypeScript or JavaScript](../examples/first-worker-package/README.md#run-a-function-from-your-app) or [Python with FastAPI](../python/first_worker/README.md#run-your-own-function).
- **Existing Nuxt 4 app.** [Add the local module](../examples/first-worker-package/nuxt/README.md) to save a CSV request from a Nitro route. Nuxt and the worker need the same persistent disk.
- **New SvelteKit app.** [Add the worker page with `sv create`](../examples/own-function/sv/README.md#start-a-fresh-app).

[Find the setup guide for your coding agent](plugins.md).

[Start a worker before the request](#start-a-worker-before-the-first-request) · [Try a forecast](worker-after-restart.md)

## Start without a function

Try an editable TypeScript worker that totals three invoices in cents. Keep a sum this small inline in a real app. Use Node 24.24+ on 24.x or 26.15.1+ on 26.x, npm 11 and Bash or Zsh. No checkout, account, key or server is needed.

Already have `invoice-worker/`? Keep it and [check the original queue](#did-my-request-save). For a fresh trial, start in a private folder without it. npm downloads the CLI on first use.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.30.0 --init --example &&
pwd -P
```

Stop if setup fails. Record the printed parent path. Run each command from there, keeping the `./invoice-worker/` prefix. A bare `first-job/worker.mjs` could run another app's worker. To try the HTTP route instead, [simulate a lost reply](#recover-a-lost-http-reply).

### Save an invoice request

Start in the folder that contains `invoice-worker/`. Keep any serving worker stopped during manual pickup. Open `./invoice-worker/sample.json` to see the JSON array of amounts in cents. Leave the file unchanged, including its newline. Check the input without running the function. Expect `"ok":true` for `[50, 75, 125]`. This checks JSON and number precision. For example, `[-1]` is valid JSON but the report rejects negative amounts.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.30.0 --check-input < ./invoice-worker/sample.json
```

In `invoice-worker/`, review `report.mts` and `first-job/job.json`. Preview executes the function with your normal Node permissions and saves nothing to the queue.

```sh
node ./invoice-worker/first-job/worker.mjs preview < ./invoice-worker/sample.json
```

Expect `{"count":3,"total":250}`. For a new request, save the same input in SQLite once. If you already tried to save it, skip to the confirmation below and use the original ID in every command.

```sh
node ./invoice-worker/first-job/worker.mjs request demo-1 < ./invoice-worker/sample.json
```

Stop on failure. If you missed the receipt, check the original ID and file. Run this read-only command alone (0.11.0+).

```sh
node ./invoice-worker/first-job/worker.mjs confirm demo-1 < ./invoice-worker/sample.json
```

[Read the JSON `status`](#did-my-request-save). Stop on any error or `conflict`, even with exit code 0. If you only wanted confirmation, stop here.

On macOS, you can [watch this ID in xbar](../examples/own-function/xbar/README.md) after closing the terminal. The menu only checks the queue.

For `pending`, close the terminal. In a new terminal, return to the path you saved and verify it with `pwd -P`. A different queue can have the same ID and input.

With approval and no other worker active, give the report up to one minute including startup. On `succeeded`, skip pickup and run only the last line.

Timed pickup requires macOS or Linux and a worker created with 0.21.0 or later. On 0.20.0, omit `--timeout-ms 60000` only if you accept a pickup without a time limit. [Keep an older worker with its queue](#did-my-request-save) and follow its own `first-job/README.md`.

```sh
node ./invoice-worker/first-job/worker.mjs work-checked demo-1 --timeout-ms 60000 < ./invoice-worker/sample.json &&
node ./invoice-worker/first-job/worker.mjs result-checked demo-1 < ./invoice-worker/sample.json
```

Expect a `succeeded` receipt with 23 bytes, then the preview result.

Pickup can time out or lose its reply after saving the result. Run `confirm` again with the same ID and file. If it says `pending`, a worker may still be running. Make sure it has stopped before retrying. Don't resubmit or create a new queue to recover.

Finish pending work before editing the function. To call it from Node or set up a separate queue after an edit, change to `invoice-worker/` and follow its `first-job/README.md`.

After the job finishes, run `node ./invoice-worker/first-job/worker.mjs summary` (0.9.0+) to count jobs without printing IDs. With only `demo-1`, expect `{"pending":0,"completed":1}`.

- Zero pending means every request saved in this queue has a result.
- With no queue, `summary` fails instead of printing zeros. Any failure leaves the counts unknown.
- Counts don't confirm a save. After a lost reply, [check the original ID and bytes](#did-my-request-save).

[Compare the saved `demo-1` result with a TypeScript SDK job](../examples/invoice-job/README.md) before deciding whether a longer calculation needs hosting. For a standalone copy of the same function, [stage and compare `demo-1`](../examples/first-worker-package/README.md#compare-the-invoice-before-choosing-a-host) on your machine with the unchanged `sample.json`.

### Recover a lost HTTP reply

Review `invoice-worker/report.mts`, [the route](../examples/invoice-job/route.mjs) and [its tests](../examples/invoice-job/route.test.mjs.template). Run this against an unedited example from 0.8.0 or later. If an older project lacks the route, keep it intact and generate the example in a different directory.

```sh
node --test ./invoice-worker/route.test.mjs
```

The tests use Web `Request` objects, a temporary SQLite queue and a separate worker. Two owners can use the same invoice ID and still get their own totals.

For your app, [connect the handler](../examples/invoice-job/route.md) and derive the owner from the signed-in session on every request. The trial folder's relative paths stop here. In your worker service, set the working directory to the absolute path of `invoice-worker/`, then [run one worker](#keep-the-worker-running-beside-your-app) on the same persistent disk as the app. Send `POST /invoices` with `Content-Type: application/json` and this body.

```json
{"id":"november","cents":[50,75,125]}
```

Expect `202` and `Location: /invoices/november`. If the reply is lost or the save returns `503 save_unknown`, send the same JSON to `POST /invoices/requests/confirm` as the same owner. This read-only check requires a handler generated by **0.12.0 or later**. It compares the amounts in order without saving or running a job.

| Confirmation | Next step |
| --- | --- |
| `200` | Expect `{"statusUrl":"/invoices/november","status":"pending"}` or the same reply with `succeeded`. Check that `Location` and `statusUrl` both match `/invoices/november`. |
| `409 id_conflict` | Stop on either POST. The saved input or job definition differs. |
| `503 status_unknown` | Stop. Check the original account and queue. The request may be missing or unreadable. |

After a matching save or confirmation, use `GET /invoices/november`. Wait between polls while pending (`202`). On completion, expect `200` with `{"count":3,"total":250}` in `result`. GET alone cannot tell you which amounts were saved.

Older handlers lack the confirmation route. Installing a new CLI leaves them unchanged. With a worker generated by 0.11.0 or later, [CLI `confirm`](#did-my-request-save) needs the internal queue ID and exact saved bytes. The URL ID alone is insufficient. Repeat `POST /invoices` with the same owner and input only if the original queue is intact and creating a missing job is still intended.

If the gateway returns 504, [try a timeout before and after the save](../examples/invoice-http/gateway-timeout.md). The client sees the same error in both cases.

### Serve the invoice from your app

For strict TypeScript, import `handleInvoiceRequest` from the `.mjs` file and keep `route.d.mts` beside it. Pass an unread Web `Request` and a stable owner ID from the server session. [Check the path after compilation](../examples/invoice-job/route.md#add-it-to-your-api). If the unchanged 0.19.3 handler gives you TS7016, [add the missing declaration](../examples/invoice-job/README.md) to the existing worker. Keep the queue and request IDs.

With a plain Node server, [connect the handler to node:http](../examples/invoice-http/README.md#use-it-in-an-existing-node-server). [Try the asynchronous API with curl](../examples/invoice-http/README.md#try-it-with-curl) over a private socket without cloning this repo. Close the client, restart the server and confirm the saved request before running the worker. Make sure your router forwards both POST paths and authenticates every request.

For oRPC, [retry a status check without resubmitting the invoice](../examples/invoice-orpc/README.md). Lose the save reply and the first read, then check the original amounts after a form edit.

For [Vike with Hono](../examples/invoice-vike/README.md), save the invoice in a POST handler in `+server.ts`. Stop Vike, run the worker and restart the app to check the result.

For self-hosted Next.js, [connect the handler to an App Router session](https://github.com/primitivesystemsdev/nextjs-background-jobs/tree/252a358b18f5346c09556f6f464fc6f1e6b8592c/invoice/next). Two users can both request `november` and retrieve their own totals after a restart. The worker and app need the same private, persistent disk.

If your team generates clients, [try the invoice OpenAPI contract](../examples/invoice-openapi/README.md#generate-a-typescript-client). A successful GET can mean the job is still pending (202) or the total is available (200). If Python calls your Node API, [generate a Python client and retry after restarting the server](../examples/python-invoice-client/README.md).

### Run it from your development tools

If a task runner can pass arguments but has no stdin, a worker created by 0.26.0 or later takes `--input-file sample.json` as the last two arguments to `preview`, `request`, `confirm`, `work-checked` and `result-checked`. Use the original regular file. The path is relative to the process working directory. Even a trailing newline counts. [Run one saved ID in VS Code or Neovim](../examples/own-function/editor/README.md), [select the right invoice folder in Zed](../examples/own-function/zed/README.md) or [try the retry check in IntelliJ IDEA](../examples/own-function/jetbrains/README.md).

If you already created `invoice-worker/`, keep that directory and skip the generator. Use a fresh demo ID if the instructions would reuse one of your own. [See other task runners](../examples/own-function/README.md#choose-how-to-run-the-worker).

## Start a worker before the first request

Use macOS or Linux with Node 24.24+ on 24.x or 26.15.1+ on 26.x. Check `gh extension list` for `primitivesystemsdev/gh-first-worker` v1.7.0 (`c5898314`). If the extension is missing, [review it before installing](#try-your-function-before-setup). If you have an older version, keep it and [try the original demo](#recover-a-lost-reply-with-github-cli) instead. With v1.7.0, run this in a terminal.

```sh
gh first-worker demo --wait
```

It starts one worker and waits until it's ready. A second process saves `wait-1` and throws away the receipt. After the worker finishes the job and exits, the demo confirms the same ID and bytes.

```json
{"id":"wait-1","workerReadyBeforeRequest":true,"after":"succeeded","result":{"count":3,"total":250},"queue":{"pending":0,"completed":1}}
```

The demo runs offline without npm or a Primitive account. It removes its temporary folder before printing the result. Your app stays unchanged.

To keep the files, [run the example in two terminals](https://github.com/primitivesystemsdev/gh-first-worker/blob/c5898314fbe5a21f2b78366edaea517e7485e34d/README.md#run-the-waiting-worker-yourself). Without GitHub CLI, [finish the first invoice with first-worker 0.28.0 from npm](../examples/first-worker-package/README.md#run-your-first-typescript-job) in a fresh private folder, then [start the waiting worker](../examples/first-worker-package/README.md#start-the-worker-before-the-request).

In those two-terminal examples, one worker takes the oldest job from a private queue on persistent local disk. It stops after one completed job (`--max-jobs 1`) or a minute without work (`--idle-timeout-ms 60000`). Neither limit interrupts a running calculation.

## Try a worker without cloning this repository

A worker saves a 100,000-row CSV and stops before acknowledging the job. Reuse the request ID on retry and you get one saved record. Change it and you get two with identical CSVs. This command tries both.

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x and npm 11. Review the [command](../examples/first-worker.mjs) and [worker](../examples/worker-crash.mjs), then approve the download and run.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.30.0
```

npm may cache the package. The worker runs offline with temporary SQLite files and needs no account or API key. It never creates a project, submits a job or changes the app. On a restricted runner, set `TMPDIR` (`TEMP` on Windows) to a writable local directory before starting npm.

For a script, append `--json`. Check for a zero exit code, `schemaVersion` 1 and two cases. Each should show the first attempt exiting with 42 and its retry exiting with 0. The two record counts should be 1 and 2. Treat a failed check as inconclusive.

To check the same retry on a hosted worker, [review the free 200-row sample](hosted-export.md#try-the-export-without-cloning-the-repo). Get permission before using shared capacity.

### Recover a lost reply with GitHub CLI

If the app loses the reply after saving a job, can a worker still pick it up? With [gh-first-worker v1.4.0 through v1.7.0](https://github.com/primitivesystemsdev/gh-first-worker/blob/c5898314fbe5a21f2b78366edaea517e7485e34d/README.md#install) installed on macOS or Linux, run this offline. Use the same Node versions as above and a writable temporary directory outside your project.

```sh
gh first-worker demo
```

The app saves an invoice and drops the reply. The same ID goes from `pending` to `succeeded`. Look for 250 cents and one completed job. The demo removes its temporary files. To keep the invoice and run each step yourself, [start with an editable worker](#start-without-a-function).

**Already installed `try-first-worker`?** [Use the folder check and the invoice sample](plugins.md#did-you-install-try-first-worker-with-github-cli). If a step fails, [tell us which one](https://github.com/primitivesystemsdev/examples/issues/new?template=worker-example.yml) using made-up data. Skip any repeat submission.

## Where will the worker run?

[Keep your existing queue](https://primitivesystemsdev.github.io/examples/where/#queue) if it meets the deadline. Otherwise, can the calculation stop when the customer closes the tab?

- **Yes.** If the code and data are safe to share, [run a stock forecast in a Next.js Web Worker](https://primitive-stockroom.vercel.app/) or [open the template](https://github.com/primitivesystemsdev/nextjs-web-worker). The 5,000 trials run off the browser’s main thread. Closing the tab stops the worker. With browser storage enabled, you can reopen the sample and run it again from the beginning.
- **No, and both processes share a machine with persistent storage.** Both need write access to the same private directory. [Test SQLite pickup](#will-the-job-finish-if-the-customer-never-retries) or download the forecast and [follow the handoff](https://github.com/primitivesystemsdev/nextjs-web-worker/blob/d20eaa2fff662dc99d7b9a5b12764626544741b4/WORKER.md) to queue the same input in SQLite.
- **No, and the app only has temporary storage.** A local queue can disappear between requests. [Save the request and its owner in PostgreSQL](plugins.md#can-a-forecast-finish-after-the-tab-closes). A hosted Primitive job runs a separately deployed TypeScript bundle without network access. [Check the limits and cost](#choose-where-the-job-runs) before approving a run.

| What you have | First test |
| --- | --- |
| A busy period and a deadline | [Compare worker counts](how-many-background-workers.md) before running more jobs in parallel |
| Node.js without npm | [Download one report worker](../examples/own-function/quick-report.md), stop the caller and read the result in another terminal. |
| A blank folder and Node.js | [Generate a TypeScript worker](#start-without-a-function) and [test its HTTP handler](#recover-a-lost-http-reply) or [save a request from the CLI](#save-an-invoice-request). |
| A Node app on one machine with persistent disk | [Save a TypeScript request](#move-a-typescript-function-out-of-the-request), stop the caller and start the worker. On a VPS, keep one worker running with [systemd](../examples/own-function/systemd/README.md) or [PM2](../examples/own-function/pm2/README.md). |
| A new SvelteKit app | [Include the worker with `sv create`](../examples/own-function/sv/README.md#start-a-fresh-app), save a report and stop Vite before finishing it |
| A new Expo Web app | [Close the tab before the worker starts](#finish-a-csv-after-closing-an-expo-web-tab) and reopen the same export |
| Nuxt 4 | [Finish a CSV export after Nuxt stops](../examples/first-worker-package/nuxt/README.md#try-one-export-locally). Without a shared disk, [practice recovering a lost receipt offline](../nuxt/README.md#recover-a-csv-receipt-without-a-shared-disk) before you [choose where the job runs](#choose-where-the-job-runs). |
| Epic Stack | [Check a forecast after a lost reply](../worker-pilot/stock/README.md#test-a-lost-reply) or [stop the app and finish the job from a separate process](https://github.com/primitivesystemsdev/epic-stack-with-primitive/blob/1f20cf6b0897892623cc7aa2791b94a9e1c6dd5f/README.md#try-it-locally). |
| A Hono app on Node with persistent disk | [Return 202 for a forecast and read it in another process](../examples/hono-forecast/README.md) |
| Existing web app on Render | [Save one invoice on a private service](../examples/invoice-job/render/README.md). Use a paid disk and a second request to check the result after a restart. |
| Docker Compose on one machine | [Put the queue on its own volume](../examples/invoice-job/compose/README.md). Replace the worker with a job pending and [read the saved invoice over HTTP](../examples/invoice-job/compose/HTTP.md). |
| A Genkit tool that needs time after approval | [Try one forecast on your machine](../examples/genkit-approved-forecast/README.md). If you lost the reply, [check the original job](../examples/genkit-approved-forecast/README.md#check-the-original-job) before doing anything else. |
| Python and SQLite | [Run a forecast without installing packages](#try-a-python-worker). Check that a second pickup skips the saved result. |
| Django Tasks with a private disk | [See why `enqueue()` can still block the request](../python/django_invoice/request.md). [Run the request test from a ZIP](https://github.com/primitivesystemsdev/examples/releases/tag/django-request-434a48f0). [Add the backend beside `manage.py`](../python/django_invoice/README.md#connect-an-existing-development-project) to submit a task after commit. |
| A FastAPI app on one machine | [Run your own Python function](../python/first_worker/README.md#run-your-own-function) or [try a forecast](../python/first_worker/README.md#start-from-one-verified-wheel). Stop FastAPI after the 202 and read the result at the same URL after restart. |
| A FastAPI app with sign-in and more than one owner | [Add the authenticated report router](../python/first_worker/README.md#add-a-worker-to-an-existing-fastapi-app) with [GitHub CLI](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/a719222ab94e42b4eafa2e36e28f0df45882bdf4/README.md#install) or a wheel. Replace its sample policy with your own owner and approval checks. Two customers can use the same ID and get different results. In a fresh project, extension v1.2.0 can add a worker that [waits for new requests](https://github.com/primitivesystemsdev/gh-fastapi-worker/blob/a719222ab94e42b4eafa2e36e28f0df45882bdf4/README.md#wait-for-a-new-request). Verified versions 1.0.0 and 1.1.0 still work for setup and the demo. |
| An Angular SSR app with Express on one machine | [Save a stock forecast and check the result after a restart](../examples/angular-forecast/README.md). Clear the previous result on sign-out. |
| A Netlify app with a calculation that can outlast a Background Function | [Measure a faster local forecast](../examples/netlify-forecast/local/README.md) or [try a lost reply](../examples/netlify-forecast/README.md) before you deploy. Check the original request with GET after a timeout. |
| A serverless route and a long, self-contained TypeScript calculation | [Try a stock forecast](../examples/first-worker-package/README.md#forecast-stock-for-a-serverless-app) or finish your own calculation locally. Then [stage and compare a standalone job](#take-the-finished-calculation-to-a-serverless-app). [Check the hosted limits](#choose-where-the-job-runs). With approval, [run a free export](hosted-export.md#try-the-export-without-cloning-the-repo) and verify the file after a retry. |
| A job that has to query a live database or call an API while it runs | [Choose a networked runtime](compare.md). Time the reads separately before moving the calculation. |

By default the SQLite queue sits beside the generated code. If you choose `--separate-state`, mount the same persistent local volume at `first-job/state/` for both the app and the worker. Run `prepare-state` once for a new queue, never to recover a request. Keep existing queues with their original workers. An older worker can silently open a different database beside its code. [Follow the volume steps](../examples/first-worker-package/README.md#keep-the-queue-on-a-docker-volume) before saving anything.

For Node.js, check `node --version` in both the app and worker. [On Node 26, upgrade to 26.15.1 or a later 26.x patch before accepting JSON](https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability). Restart both processes. Keep your generated files, queue and request IDs in place. Reinstalling the CLI does not update a running app.

Did you start with first-worker 0.6.x? Finish those requests on patched Node 24 with the original files. Keep that queue for old IDs. To start new work on Node 26, use a fresh directory or a new queue name with 0.7.0 or later. The SDK walkthroughs still use Node 24.

### Finish a CSV after closing an Expo Web tab

Try this single-user demo on a private Mac or Linux machine with npm and Node 24.24+ on 24.x or 26.15.1+ on 26.x. Expo Router and a separate Node worker share a local SQLite file. There’s no sign-in.

```sh
npx create-expo@5.1.11 reports --template https://github.com/primitivesystemsdev/examples/tree/c15745160e0fda7f6123ab2d53bb0d35e7144de3/expo
cd reports
npm run web
```

1. Use the local web URL and skip the Expo Go QR code. Leave Expo running.
2. In a second terminal in `reports`, run `npm run setup:worker` once.
3. Choose **Check saved request**, then **Save request**. If the reply goes missing, choose **Check saved request** again.
4. Once you see **Saved**, close the tab. Run `npm run work:november` in the second terminal. Reopen the page to see 100,000 rows.

[Verify the local CSV](../expo/README.md#run-on-expo-web). Without a shared disk, [try a separate 200-row hosted export](hosted-export.md#try-the-export-without-cloning-the-repo) only with approval.

## Try a Python worker

Without a checkout, [download a Python worker](../python/first_worker/README.md#run-a-batch-without-http) and save one timesheet in SQLite. Approve it in one shell and finish it in another. You can replace the calculation in a fresh copy.

Using FastAPI BackgroundTasks? [Move the restart point in your browser](https://primitivesystemsdev.github.io/examples/fastapi/), [compare two invoice routes with GitHub CLI](../worker-pilot/fastapi/README.md#compare-backgroundtasks-with-a-saved-request) or [stop a real Uvicorn process](../worker-pilot/fastapi/README.md#run-it-without-cloning). Both local tests run on macOS or Linux and stop only their own processes.

**Need a download after the tab closes?** [Save an invoice PDF from a restarted FastAPI app](../python/first_worker/README.md#download-a-saved-invoice-pdf). The sample payment of 125 cents takes at least two invoices to match.

How often does a shop with 300 units run out of stock? This [test](../python/test_async_stock.py) approves one synthetic forecast in a temporary directory. It runs offline without Node.js, a server, an account or an API key.

Run it from the root of this checkout in Bash or Zsh with Python 3.11+ and SQLite.

```sh
PYTHONPATH="$PWD/python" python3 -BPS -m unittest -v \
  test_async_stock.AsyncStockTest.test_fresh_process_handoff
```

Expect one test and `OK`. The caller exits after approval. A separate process picks up the pending request. A fresh process reads the result. The test verifies 49,415 stockouts in 100,000 simulated months and a second pickup that saves nothing. It then removes the database.

To keep the result, [run each step yourself](../python/async-stock.md#try-a-local-forecast).

## Move a TypeScript function out of the request

The [example function](../examples/own-function/README.md) summarizes 20 request durations. A report this small can stay in the request. Finish it once to learn the steps, then use your own function. If yours takes minutes, [add a deadline](#run-a-15-minute-calculation).

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x. From a checkout on Node 24, `node --test examples/own-function/worker.test.mjs` runs a temporary local test.

For this example, open `examples/own-function` in a fresh checkout. If a request may already exist, [check the original](#did-my-request-save) before doing any work. Review the [worker code](../examples/function-worker.mjs) and [report](../examples/own-function/src/report.ts). Run every command below from that directory, which holds `src/report.ts`, `sample.json` and, after setup, `first-job/`.

### Try your function before setup

On macOS or Linux, `gh first-worker try` runs the report without creating `first-job/`. To try it with a coding agent, [preview the TypeScript skill](plugins.md#try-a-typescript-function-with-github-cli).

Check `gh extension list`. GitHub CLI can show a short commit ID instead of the version. For `primitivesystemsdev/gh-first-worker`, keep v1.5.0 (`2cb12b46`), v1.5.1 (`012b0c20`), v1.5.2 (`73da2fdb`), v1.6.0 (`d155df1e`) or v1.7.0 (`c5898314`). These versions all support the trial. For a different version or source, leave it in place and [use the npm check](#can-the-function-run-on-its-own).

For a new install, [review v1.7.0](https://github.com/primitivesystemsdev/gh-first-worker/tree/c5898314fbe5a21f2b78366edaea517e7485e34d) first. GitHub access is required for the download.

```sh
gh extension install primitivesystemsdev/gh-first-worker --pin v1.7.0
```

To check that the export exists without running the file, use `gh first-worker check './src/report.ts#buildReport'`.

**The trial runs the file with your local permissions, without a sandbox.** Read all of it first, including code outside the function. Use a writable temporary directory outside the project.

```sh
gh first-worker try './src/report.ts#buildReport' < sample.json
```

```json
{"id":"try-1","before":"pending","after":"succeeded","result":{"region":"São Paulo","requests":20,"p95Ms":260,"overBudget":2},"queue":{"pending":0,"completed":1}}
```

The worker runs a private `.mts` copy. The command removes that copy and its temporary queue before printing the result. It never resumes a saved request.

For your own function, use a self-contained `.ts` or `.mts` file and synthetic JSON. Leave out network calls, file access and other side effects. Static runtime imports fail, and the trial has a 30-second limit. [See all limits](https://github.com/primitivesystemsdev/gh-first-worker/blob/c5898314fbe5a21f2b78366edaea517e7485e34d/README.md#try-your-function-before-setup).

| Command | Runs your code | What it leaves |
| --- | --- | --- |
| `gh first-worker try` | Yes | No worker or queue after a clean finish |
| `gh first-worker check` | No, read-only | Nothing |
| `gh first-worker init` | No | An editable worker in `first-job/` |

For a serverless host, start from a report saved in `first-job/`. A `try` run leaves no queue to stage from. If `sample-1` has already succeeded there, [stage and compare it with GitHub CLI](#stage-and-compare-with-github-cli).

### Can the function run on its own?

If you already checked the export with GitHub CLI, go to [setup](#save-and-finish-one-request). With npm 11, check the TypeScript export before creating a queue with this command.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.26.0 --check-entry './src/report.ts#buildReport'
```

Expect `Static ESM link passed` and the source digest. The check uses Node's experimental VM modules. It never runs the file, opens SQLite or uploads the source.

- **CommonJS app?** Put the calculation in a new `.mts` file. Use its path, for example `./src/report.mts#buildReport`, in both `--check-entry` and `--init --from`. Leave any file used by a pending job in place.
- **Runtime import or re-export?** Keep the function in [a local worker](#save-and-finish-one-request) beside its dependencies or move just the calculation into a separate file.
- **Passed?** Review the source for side effects, subprocesses, environment variables, `import()` and `require()`. Linking can't tell you whether the export is callable. Finish a request locally before you [stage a copy](#take-the-finished-calculation-to-a-serverless-app).

### Save and finish one request

If `first-job/` exists, skip setup. Keep its worker, queue, entry and dependencies together, and use the [commands for its version](#run-a-15-minute-calculation). A newer CLI doesn't update it.

Otherwise, save the path from `pwd -P`. Choose one setup method below. For a first trial, use synthetic input and a calculation you can safely repeat. Check the saved result before changing the app’s routes. If the server may have already accepted the work, skip this trial and use the app’s authenticated status route.

**GitHub CLI on macOS or Linux**

Check `gh extension list`. These setup commands work with v1.2.0 through v1.7.0, so keep any of those. For another installed version, leave it in place and use the npm steps below. If the extension is missing, [review and install v1.7.0](#try-your-function-before-setup). Setup works offline after installation. For an example without npm, [save and check an invoice in VS Code](../examples/own-function/editor/README.md#use-github-cli) or [finish it in a second terminal](https://github.com/primitivesystemsdev/gh-first-worker/blob/04ccee6a3f049e6083cc9d40ee8fc11723d4f501/README.md#try-an-invoice-in-two-terminals).

To see whether the calculation stands alone, run the optional check from the app root.

```sh
gh first-worker check './src/report.ts#buildReport'
```

This links the export without evaluating the module or creating files. [Read the result](#can-the-function-run-on-its-own) and review the code before running it.

Once you've chosen the function, create the worker.

```sh
gh first-worker init './src/report.ts#buildReport'
```

**npm 11**

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.26.0 --init --from './src/report.ts#buildReport'
```

**pnpm**

Change to the package containing `src/report.ts` and `sample.json`, for example `cd apps/web`. Check `pwd`. With pnpm 10.34.10 and 11.29.1, `dlx` rejects `--filter`. Running from the workspace root can select an unrelated file with the same name.

```sh
pnpm --config.ignore-scripts=true dlx @primitivesystemsdev/first-worker@0.26.0 --init --from './src/report.ts#buildReport'
```

After setup succeeds, check the entry and export in `first-job/job.json`. Review the code and dependencies. Get permission to run their top-level code in the worker environment. For a worker created before 0.15.0, [check the import manually](../examples/first-job.md#check-the-module-before-saving-a-request).

```sh
node first-job/worker.mjs check-module
```

Require `{"status":"loaded"}` and exit code 0. This checks the import and export without calling the calculation or opening the queue. [If the import fails](#what-if-the-app-loads-the-module-but-node-cant), stop here. An import inside the function can still fail during pickup.

Choose one ID. Use `sample-1` below or `demo-1` from setup. Running both saves two jobs.

```sh
node first-job/worker.mjs request sample-1 < sample.json
```

If the reply is missing, [check the original request](#did-my-request-save). Stop on an error or mismatch. Keep `sample.json` unchanged. For different input, use a new ID throughout.

After `pending`, reopen the same directory in a fresh shell. With approval and no other worker running, pick up only that request. For `succeeded`, run only the last line. Both commands need a worker generated by 0.20.0 or later. This pickup has no time limit. For a long calculation, [check which time limits your worker supports](#run-a-15-minute-calculation) before starting.

```sh
node first-job/worker.mjs work-checked sample-1 < sample.json &&
node first-job/worker.mjs result-checked sample-1 < sample.json
```

For the example report, expect a `succeeded` receipt with 64 bytes, then the saved result.

```json
{"region":"São Paulo","requests":20,"p95Ms":260,"overBudget":2}
```

If the calculation throws, the request stays pending. List up to 20 waiting IDs with `node first-job/worker.mjs pending` (0.2.1+). If `more` is true, append `--after LAST_ID` with the last ID on the page (0.3.0+). You can [run a later report by ID](../examples/first-job.md) while you investigate.

**For your own function,** run the same steps from the trusted package that owns the file.

- Change the path and export name. In a CommonJS package, use a new `.mts` entry.
- Supply a small synthetic `sample.json`. The function takes one JSON value and returns plain JSON, up to 256 KiB each way.
- Return a value such as `[]` for empty input. Don't call `process.exit()`. Workers older than 0.9.0 can then exit 0 without a result.
- Use file extensions in relative imports. Node ignores `tsconfig.json` paths.
- Leave out email, payments, other side effects and subprocesses. Pickup uses your normal permissions and can repeat the calculation after a crash.
- Keep the function and its dependencies unchanged while a request is pending. Put a fix in [a new queue](#run-an-edited-or-second-function). Keep `first-job/requests.sqlite` private.

Everything here stays on your machine. Your route still calls the function directly until you change it. [Choose where the job runs](#choose-where-the-job-runs) before using the hosted service.

### Return 202 from a Node route

On one machine with persistent disk, import `createJobHandler` from `./first-job/route.mjs`. A worker generated with 0.22.0 or later includes the [handler and types](../examples/first-job.md#let-a-web-request-start-work). If that file is missing, keep the old worker and queue. Try the [forecast walkthrough](../examples/first-worker-package/README.md#return-202-for-your-own-function) in a new folder.

[The Hono route](../examples/hono-forecast/routes.mts) shows how to check the session and load one approved revision. Your app keeps the owner, globally unique key and exact JSON bytes. Check CSRF and permission to save before accepting an empty POST. Check read access again before returning the result. Run the worker separately.

If the POST reply disappears, [use GET for the same revision](../examples/hono-forecast/README.md) from the same account. A 202 means the request is pending. A 200 contains the selected result. [See when the page learns the result](https://primitivesystemsdev.github.io/examples/accepted/). [Try five GETs with increasing delays](../examples/hono-forecast/README.md#poll-an-asynchronous-api-after-a-202) and stop early when the answer arrives. For 409 or 503, stop and check the original approval, queue and files. Don’t create another request to check the first one.

### What if the app loads the module but Node can't?

Suppose your app imports `@pricing/price` from `apps/reports/src/quote.ts`. A bundler may resolve the alias using `tsconfig.json`. Plain Node doesn't. If the actual file is `packages/pricing/price.ts`, the relative import from `quote.ts` is

```ts
import { price } from "../../../packages/pricing/price.ts"
```

If anything is pending, finish it with the original files before editing. Changing the entry invalidates its pin. From `apps/reports`, [create a new named worker](#run-an-edited-or-second-function) with `'./src/quote.ts#quote'` if the export is `quote`. Check that worker before saving. Keep the original queue for old IDs.

### Take the finished calculation to a serverless app

If your host discards files between requests, keep the SQLite queue on your development machine. Check whether a standalone job can reproduce one saved result before you upload code or pay for a run. You can use the npm commands below without cloning this repository.

**Does the calculation take 30 seconds or more?** For a 45-second report, [stage it with a longer timeout](../examples/first-worker-package/README.md#stage-a-job-that-takes-over-30-seconds) in a fresh folder. Use that guide through the preview. If the calculation finishes comfortably within 30 seconds, follow the commands below.

- `--timeout-ms` limits the local worker. It doesn’t carry over to the staged job.
- `--timeout-seconds` sets the staged job’s limit. Above 30, use the same value to stage, compare and check the preview. Changing a staged file invalidates the comparison.
- `--max-credit-micro-usd` checks the estimate for one run. The longer preview requires it. This local check can’t set an account spending limit.

No calculation yet? [Run the stock forecast](../examples/first-worker-package/README.md#forecast-stock-for-a-serverless-app) with `--init --forecast`. Expect 623 stockouts in 10,000 simulated months. To stage it from the folder that contains `forecast-worker/`, replace the `npx` command in the staging block with `(cd ./forecast-worker && npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.30.0 --stage-job demo-1 measure "$stage" < sample.json)`. Keep the `&&` after it. For the comparison, read `./forecast-worker/sample.json`. If each block runs in a fresh shell, print `$scratch` after staging and set `scratch` and `stage` to the same paths before each later block.

**Finished the invoice example?** From the folder that contains `invoice-worker/`, [stage and compare `demo-1`](../examples/first-worker-package/README.md#compare-the-invoice-before-choosing-a-host) with the original `sample.json`. If the comparison runs in a fresh shell, return to `invoice-worker/` and restore `scratch` and `stage` first. After a match, you can [check the cost](#check-the-cost-before-uploading-a-job) in the same shell.

For your own function, start with a completed synthetic request in a trusted `first-job/` directory. If the result is in `first-job-v2/`, [use the named worker steps](#stage-and-compare-a-named-worker) instead. Both queues can hold `sample-1`, and the commands below read only `first-job/`. Run these commands from its parent. Keep the original worker, source and exact input bytes. Staging runs the worker’s read-only `confirm` command, available since 0.11.0. If you use separate state, mount the original queue first.

Use a named export from one self-contained `.ts` or `.mts` file and a [small JSON object](../examples/bring-a-job/README.md#check-the-bundle) or top-level array. An array, on its own or in a field, can hold 1–1,000 numbers or 1–1,000 flat records with matching field names and types. For example, every item in `{"parcels":[{"grams":350},{"grams":420}]}` needs just one numeric `grams` field. Staging doesn't support `.mjs` entries or the generated CSV worker. [Check the entry](#can-the-function-run-on-its-own) before staging. Keep calculations that need other files or packages in the app's environment. For a different request, replace `sample-1` with its ID and `measure` with an unused job name.

For the 30-second path, stage the job in Bash or Zsh with npm 11. The review copy keeps your exact source bytes in `jobs/calculation.ts` inside an ESM package. The calculation runs in the comparison step.

The hosted limit of 256 KiB includes the `{"input":…}` wrapper and the `items` field added for a top-level array. Starting in 0.15.1, `--stage-job` checks the serialized request before writing any files. If it is too large, save a smaller sample under a new ID. Keep the original bytes for the original request.

Already have gh-first-worker v1.6.0 or v1.7.0? [Use its stage and compare commands](#stage-and-compare-with-github-cli) in place of the next two npm blocks.

```sh
umask 077
scratch=$(mktemp -d "${TMPDIR:-/tmp}/bring-job.XXXXXXXX") &&
stage="$scratch/review" &&
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.30.0 --stage-job sample-1 measure "$stage" < sample.json &&
cat "$stage/jobs/"*
```

**Stop and read all three files.** Staging doesn't check your source for imports, secrets, network calls or file access. The next command runs the code with your normal permissions. Continue in the same terminal only if you trust all of it.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.30.0 --compare-job "$stage" < sample.json
```

Expect `{"mode":"local","matchesSavedResult":true,"job":"measure"}`. Stop on any error. This comparison stops at 30 seconds. If you hit that limit, skip the preview. [Stage it again with a longer limit](../examples/first-worker-package/README.md#stage-a-job-that-takes-over-30-seconds) in a fresh path. To stay within 30 seconds, finish a smaller synthetic input locally under a new ID, then stage that request.

#### Stage and compare with GitHub CLI

Use this path on macOS or Linux if you have gh-first-worker [v1.6.0](https://github.com/primitivesystemsdev/gh-first-worker/blob/d155df1eab39871637c40c7fc1c470c2c4e9fbb5/README.md#try-a-finished-report-as-a-primitive-job) or [v1.7.0](https://github.com/primitivesystemsdev/gh-first-worker/blob/c5898314fbe5a21f2b78366edaea517e7485e34d/README.md#try-a-finished-report-as-a-primitive-job) and `sample-1` has succeeded in `first-job/`. For a named worker, [use the npm steps](#stage-and-compare-a-named-worker). Your working directory needs the original `first-job/` and `sample.json` with the exact bytes you saved. The worker must be one you trust and include `confirm`. Use Node 24.24+ on 24.x or 26.15.1+ on 26.x, and check the [source and input limits](#take-the-finished-calculation-to-a-serverless-app) first.

```sh
gh first-worker --help
```

Look for `stage`, `compare` and `check-preview`. If they're missing, leave your version in place and use the npm commands above. For a new install, [read the setup steps](https://github.com/primitivesystemsdev/gh-first-worker/blob/c5898314fbe5a21f2b78366edaea517e7485e34d/README.md#install).

Staging runs your worker's `confirm` command. Comparing runs the calculation. Both run locally with your permissions, without a sandbox. No Primitive account or npm download is needed for these two steps. Start in Bash or Zsh.

```sh
umask 077
scratch=$(mktemp -d "${TMPDIR:-/tmp}/bring-job.XXXXXXXX") &&
stage="$scratch/review" &&
gh first-worker stage sample-1 measure "$stage" < sample.json &&
cat "$stage/package.json" "$stage/comparison.json" "$stage/jobs/"*
```

**Stop and read every file.** If you trust the code, compare it in the same terminal.

```sh
gh first-worker compare "$stage" < sample.json
```

Expect `{"mode":"local","matchesSavedResult":true,"job":"measure"}`. Stop on any error. Keep this terminal open and leave the staged files unchanged for the cost check below. That step still needs the standalone CLI and an npm download for the builder.

### Check the cost before uploading a job

Stay in the same terminal. Use Node 24.24+ on 24.x, npm 11 and the [verified CLI 0.2.0](https://primitivesystems.dev/docs/install) installed in a separate project. Set `cli` to its absolute path. The npm command downloads the builder and its platform binary. Review those packages before you proceed. Validation and the dry run build locally.

```sh
cli=/absolute/path/to/cli-project/node_modules/.bin/primitivectl
npm install --prefix "$stage" --workspaces=false --ignore-scripts --include=optional --no-save --package-lock=false esbuild@0.28.2 &&
(cd "$stage" && "$cli" validate jobs/measure.ts --json > "$scratch/validate.json") &&
(cd "$stage" && "$cli" deploy --dry-run jobs/measure.ts --json > "$scratch/preview.json")
```

Stop on any error. Keep the stage and the two JSON files together and private. To check the reservation for one run, choose a limit in microdollars. This example sets it to one US cent.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.26.0 --check-preview "$stage" "$scratch/validate.json" "$scratch/preview.json" --max-credit-micro-usd 10000
```

With gh-first-worker v1.6.0 or v1.7.0, you can replace that npm command with this one after validation and the dry run succeed. It makes the same checks offline without running the report.

```sh
gh first-worker check-preview "$stage" "$scratch/validate.json" "$scratch/preview.json" --max-credit-micro-usd 10000
```

In our [stock forecast](../examples/first-worker-package/README.md#forecast-stock-for-a-serverless-app) test the preview reserved 9,000 microdollars. A limit of `9000` passed. Changing just the limit to `8999` stopped the check. Use the estimate from your files. A failed check can also mean a changed file, price revision or reservation. Read the message before changing the limit.

The [bundle check](../examples/bring-a-job/README.md#check-the-bundle) expects the original 30-second job with one attempt. The two saved estimates must agree on a 90-second reservation and show no added cost to deploy. The check reads local records. It cannot check a live balance, enforce a spending limit on the service or authorize an upload.

### Decide whether to move this calculation

A match covers this input on your machine. A hosted job starts with a new request and never reads your SQLite queue. You can [test the server-side handoff](../examples/bring-a-job/README.md#did-the-deployed-calculation-match) with simulated responses first. Before you [connect the app](../examples/bring-a-job/README.md#connect-the-app), check four things.

- The trial allows 30 seconds and one attempt. The local worker accepts up to 256 KiB each way. Staging checks that the saved result fits in 64 KiB of UTF-8 JSON. For a hosted run, keep the request including its `input` wrapper within 256 KiB. For longer work, use a development project and [stage again with `--timeout-seconds`](../examples/first-worker-package/README.md#stage-a-job-that-takes-over-30-seconds), up to [one hour per attempt](#choose-where-the-job-runs).
- The parser and schema come from one sample. Tighten both for your real inputs. Test valid and invalid inputs and validate again after editing.
- A hosted job can’t call an API or query your database. Read the data in your app and send only the fields the calculation needs. If the local input is a top-level array, the hosted job takes it as `items`. The invoice becomes `{"items":[50,75,125]}` and the function still receives `[50,75,125]`.
- Get approval to upload the code and set the active version. Ask separately before sending input or spending credit on a run.

To write the adapter yourself, [compare the same function with an SDK job](../examples/own-function/README.md#compare-the-same-report-with-the-typescript-sdk). Check its parser, cancellation and output locally, then verify the bundle before deciding whether to deploy it.

### Did my request save?

To check only, use `confirm` on a function or invoice worker generated by 0.11.0 or later. It never submits a request or runs your function. Check the original path with `pwd -P` and verify the original disk. Two queues can have the same ID and input.

Use the saved ID and original file. The raw bytes must match, including whitespace and the final newline. Pick one command and run it alone.

Run this from the app package. For a named worker, use its original directory instead of `first-job/`.

```sh
node first-job/worker.mjs confirm sample-1 < sample.json
```

For the invoice, run this from the folder containing `invoice-worker/`. For a forecast, use `./forecast-worker/` in both paths.

```sh
node ./invoice-worker/first-job/worker.mjs confirm demo-1 < ./invoice-worker/sample.json
```

Read the JSON before doing anything else. Never chain another command to `confirm` with `&&`. An ID-only `status` lookup cannot compare input.

| Reply for the expected ID | What to do |
| --- | --- |
| `pending` | The bytes and job definition match. Wait if another worker might be running. |
| `succeeded` | The request matches. Skip pickup. |
| `conflict` | The bytes or job definition differ. **Stop, even though the exit code is 0.** |
| Missing ID, wrong ID or any error | Stop. No match is confirmed. Never resubmit to find out. |

For confirmation alone, finish here. On 0.20.0+, skip straight to the checked commands for [your function](#save-and-finish-one-request) or [the invoice](#save-an-invoice-request). With approval, `work-checked` runs one matching pending job. `result-checked` prints only a matching completed result. Neither submits work. Stop on failure. After an interruption, confirm again.

Check the original `first-job/requests.sqlite` or the volume mounted at `first-job/state/` with `--separate-state`. Restore the original queue and code if needed. Never prepare a new queue to recover an ID. A match covers only one request.

From Node, authorize the caller and use `const reply = await readJobStatusChecked(id, bytes)` from `./first-job/client.mjs`. Continue only if `reply.ok` is true. Here a conflict is `{ ok: false, outcome: "conflict" }`. Stop on that or `unknown`. [See the complete check](../examples/first-worker-package/README.md#did-my-request-save).

Does your app already store the approved input? [Check a report after the browser closes](../examples/own-function/README.md#when-the-input-already-lives-on-your-server). The GET handler looks up the original bytes on the server and checks access again before showing the result.

A newer CLI leaves existing workers unchanged. If the generated guide lacks `work-checked`, keep the original worker, queue and instructions. Before 0.11.0 there is no `confirm`. Repeating a request can create work. Don't use it as a check.

### Queue it from your server

A function worker created with 0.3.0 or later includes `first-job/client.mjs`. After `sample-1` succeeds, replay it in Bash or Zsh from the same directory. This submits work if the request is missing.

```sh
node --input-type=module <<'JS'
import { readFile } from "node:fs/promises";
import { requestJob, readJobStatus } from "./first-job/client.mjs";

const id = "sample-1";
const saved = await requestJob(id, await readFile("sample.json"));
if (!saved.ok) throw Error(saved.outcome);
const current = await readJobStatus(id);
if (!current.ok) throw Error(current.outcome);
if (current.receipt.status !== "succeeded") throw Error(current.receipt.status);
console.log(JSON.stringify(current.receipt));
JS
```

Expect the same `succeeded` receipt with 64 bytes. The client never runs the calculation. [Try the HTTP handler](../examples/own-function/README.md#serve-a-report-from-a-node-app) to queue the same report for two users and download each result separately.

In your server, authorize the caller and save the owner, a stable ID and the original JSON bytes. Pass that ID and those bytes to `requestJob`. Keep the server and worker on the same machine. `not_started` means the arguments were rejected. On `unknown`, stop and [check the original ID and bytes](#did-my-request-save) with `readJobStatusChecked`. A newer CLI leaves an existing worker unchanged.

With the [HTTP handler](../examples/own-function/README.md#lost-the-save-reply), send the original bytes to `POST /reports/:id/confirm` as the same user. Only 200 confirms a save. Stop on 409 (conflict) or 503 (unknown). An older handler may return 404. Repeating the original POST can create work.

### Keep the worker running beside your app

Start one worker alongside the app. For a function worker generated by first-worker 0.5.0 or later, run this from the app directory.

```sh
node first-job/worker.mjs serve --timeout-ms 120000
```

It checks for new requests on its own and waits up to ten seconds between empty checks. Stop it with Ctrl-C before trying `work-next` by hand. If a call fails or times out, the worker exits. Check `node first-job/worker.mjs pending` and the saved status before you run it again. The oldest request goes first.

On a Linux VPS, use a [systemd user service](../examples/own-function/systemd/README.md). If your app already uses PM2, [run the worker with PM2](../examples/own-function/pm2/README.md) instead. Keep the app and worker on the same private disk. Give each queue one worker.

In your app, look up the request ID for the signed-in user. Read a finished report with the receipt from that queue. After `sample-1` succeeds, run this in Bash or Zsh from the directory that contains `first-job/`. Expect the same JSON as the `result` command above.

```sh
node --input-type=module <<'JS'
import { readJobStatus, readJobResult } from "./first-job/client.mjs";
const current = await readJobStatus("sample-1");
if (!current.ok) throw Error(current.outcome);
if (current.receipt.status !== "succeeded") throw Error(current.receipt.status);
const saved = await readJobResult(current.receipt);
if (!saved.ok) throw Error(saved.outcome);
console.log(JSON.stringify(saved.value));
JS
```

### Run a 15-minute calculation

[Save the request](#queue-it-from-your-server) and return 202 once the save is confirmed. The worker can finish after the gateway stops waiting.

These steps run one saved request, `report-1`, with a 20-minute limit. Use macOS or Linux and a worker generated by **0.21.0 or later**. For an existing queue, [check its version](#older-workers) first.

Use a trusted, repeatable calculation. Return a JSON value. Avoid console output, side effects and subprocesses. It runs in a child process with an empty environment and your local permissions.

Work from the app directory. Replace `report-1` and `sample.json` with the original ID and unchanged file in every command. For a named queue, replace `first-job` too.

1. Stop every worker on this queue and wait for them and their children to exit. Then confirm the request.

   ```sh
   node first-job/worker.mjs confirm report-1 < sample.json
   ```

2. Read the JSON `status`. Exit code 0 alone doesn't mean a match.

   - For `pending`, continue only if this calculation is approved to run now.
   - For `succeeded`, skip to step 4.
   - For `conflict`, stop even though the exit code is 0. The input or job definition differs.
   - On any error, stop and [check the original queue](#did-my-request-save).

3. Run only that request. The command checks the original input again before starting.

   ```sh
   node first-job/worker.mjs work-checked report-1 --timeout-ms 1200000 < sample.json
   ```

   The limit includes child startup. The maximum is one hour. Older pending requests keep their place.

4. After `succeeded`, read the result.

   ```sh
   node first-job/worker.mjs result-checked report-1 < sample.json
   ```

**Timeout, lost reply or Ctrl-C?** The result may already be saved. Go back to step 1 with the same ID and file. Ctrl-C lets the child finish within its limit. Killing the parent can leave the child running, so check that both have stopped. Retry only if `confirm` then says `pending`. The calculation starts from the beginning.

#### Older workers

Updating the CLI leaves existing workers unchanged. Finish their requests with the original worker and queue. Follow steps 1 and 2, then use the row for the version that generated the worker.

| Version | Pickup | Input checked at pickup | Time limit | Read the result |
| --- | --- | --- | --- | --- |
| 0.20.0 | `work-checked report-1 < sample.json` | Yes | No | `result-checked report-1 < sample.json` |
| 0.17.0–0.19.x | `work-next --id report-1 --timeout-ms 1200000` | No, ID only | Yes | `result report-1` |
| 0.11.0–0.16.x | `work-next --id report-1` | No, ID only | No | `result report-1` |
| Before 0.11.0 | Stop. There is no `confirm`. Follow the worker's own guide. | | | |

Put `node first-job/worker.mjs` before each command. On 0.20.0, `work-checked` rejects `--timeout-ms` without running the job. If you require both an input check at pickup and a time limit, stop here. An ID-only pickup cannot enforce both.

#### Run the whole queue

If the worker supports `serve` and every request can run, [start the loop](#keep-the-worker-running-beside-your-app) with `serve --timeout-ms 1200000`. It takes the oldest pending job first and processes new arrivals too.

If the app can't share persistent disk with a worker, [check where the worker can run](#where-will-the-worker-run).

### Run an edited or second function

Keep the original code and dependencies until the queue is empty. A job pins the entry file. An imported helper can still change its answer while a request waits. For a new local queue, [check one rule before each pickup](../examples/bring-a-job/README.md#check-a-helper-at-pickup). The example pauses a report if a helper starts counting requests at the exact time limit as late.

Use the commands below for a new job on persistent disk. If the original worker uses `--separate-state`, [give the next version a new volume](../examples/first-worker-package/README.md#keep-the-queue-on-a-docker-volume). Append `--separate-state` after `--name v2` and stop after setup. Mount the new volume at `first-job-v2/state/` and prepare it once before the first request. Keep the original volume for old IDs.

If `first-job-v2` exists, choose an unused label and change it on every line. Stop if setup fails. After editing `buildReport`, create a separate worker from the same directory in Bash or Zsh. For a second function, put it in its own file and change the path, export and sample below. Adding it to `report.ts` changes the entry that `first-job` checks.

With pnpm, stay in the app package and replace `npx --workspaces=false --ignore-scripts --yes` on the first line with `pnpm --config.ignore-scripts=true dlx`.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.30.0 --init --from './src/report.ts#buildReport' --name v2
```

Review the new entry and dependencies. With permission to run their top-level code, check the new worker.

```sh
node first-job-v2/worker.mjs check-module
```

Stop unless the command exits 0 and prints `{"status":"loaded"}`. Get permission to run the calculation before continuing.

```sh
node first-job-v2/worker.mjs request sample-1 < sample.json &&
node first-job-v2/worker.mjs work-checked sample-1 < sample.json &&
node first-job-v2/worker.mjs result-checked sample-1 < sample.json
```

Expect `pending`, `succeeded` and the new result. If pickup fails and you fix the entry file, use another new label. Considering a serverless host? [Stage and compare this result](#stage-and-compare-a-named-worker) first.

For new requests, change your server's import to `./first-job-v2/client.mjs`. Each directory has its own IDs, so `sample-1` here is separate work. Keep `first-job/` where it is and read its earlier requests there.

If you edited the entry while `first-job` had pending requests, set the edit aside and restore the exact earlier file and dependencies. Run `node first-job/worker.mjs work-next` for each pending request. Stop and inspect any failure. Once the old queue is idle, put the edit back before using `first-job-v2` again.

After an edit, a `first-job` created with 0.4.0 or later rejects new IDs with `No new request saved`. Its `requestJob` returns `unknown`. With 0.11.0 or later, use `confirm` with the original ID and bytes to look for a saved request. It compares the recorded job definition in `job.json`. It can still match after an entry file edit. Restore the original code before pickup. A worker older than 0.4.0 may save the request and fail at `work-next`.

#### Stage and compare a named worker

Start after `sample-1` succeeds in `first-job-v2/`. Use Bash or Zsh with npm 11 in the directory that contains it. Keep the original `sample.json` bytes and any separate state volume in place. Check the [source and input limits](#take-the-finished-calculation-to-a-serverless-app). For 30 seconds or more, [set a longer timeout](../examples/first-worker-package/README.md#stage-a-job-that-takes-over-30-seconds).

Use the label from setup. **Without `--name v2`, staging reads `first-job/`**, which can hold the same ID and input with a different answer. Use CLI 0.30.0 or later to select a named worker.

```sh
umask 077
scratch=$(mktemp -d "${TMPDIR:-/tmp}/bring-job.XXXXXXXX") &&
stage="$scratch/review" &&
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.30.0 --stage-job sample-1 measure "$stage" --name v2 < sample.json &&
cat "$stage/jobs/"*
```

Look for `from first-job-v2/` in the first line of output. Stop on any error or another directory name. **Read all three files.** Check that `jobs/calculation.ts` in the new folder matches the function you meant to use. Staging copies the code without running the calculation. The next command runs it with your permissions. Continue in the same terminal only if you trust it.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.30.0 --compare-job "$stage" < sample.json
```

Expect `{"mode":"local","matchesSavedResult":true,"job":"measure"}`. Stop on any error. `--compare-job` rejects `--name`. It checks the result digest that staging saved from `first-job-v2/`, so it can't switch queues.

Both steps run on your machine. Nothing is uploaded or deployed. You can [check the build and cost](../examples/first-worker-package/README.md#check-a-30-second-job-locally) in the same terminal, then [decide whether to move the calculation](#decide-whether-to-move-this-calculation). Uploading code and paying for a run need separate approvals.

## Start a new Node.js project on GitHub

Open the [Node background worker template](https://github.com/primitivesystemsdev/node-background-worker) and choose **Use this template → Create a new repository**. Clone your copy. The local worker uses Node 24.24+ on 24.x and SQLite. There are no dependencies to install.

From the project root, run `node --test first-export/worker.test.mjs`. Then save a request.

```sh
cd first-export &&
node worker.mjs request november 2026-11
```

After a successful request, close the terminal. From the project root in a new terminal, let the worker find the request without its ID.

```sh
cd first-export &&
node worker.mjs work-next &&
node worker.mjs status november &&
node worker.mjs work-next
```

The first pickup saves 100,000 rows. The second prints `{"status":"idle"}` on a fresh project. For a replay in VS Code, use **Tasks: Run Task → Worker: Run November and check replay**. It targets November by ID and leaves other requests alone.

## Add a local worker to an existing app with shadcn

If your host has only temporary disk, [test the approval and status routes offline](https://github.com/primitivesystemsdev/typescript-sdk/blob/c22b05664f05a2ffd958d964f638c59f6b566eea/skills/serverless-worker-routes/SKILL.md#3-run-the-fixture). Simulate two approvals and a lost reply before you connect a service.

For a Next.js 16 App Router project with sign-in and PostgreSQL, [preview the 18 files shadcn would add](https://github.com/primitivesystemsdev/typescript-sdk/blob/c22b05664f05a2ffd958d964f638c59f6b566eea/examples/forecast/next.md#add-the-example). The owner can review the price, approve once and reopen the same forecast by ID.

- For a team using shadcn MCP, [let your editor find both the report worker and the AI SDK approval panel](shadcn.md). The direct installs below work without adding a registry.
- For a Node HTTP handler and a background job, [install the report worker](../examples/own-function/README.md#install-the-report-in-an-existing-app). Run the sample from your app root and check the 64-byte download. If your app already has a reports endpoint, [bind the next calculation to a separate path](../examples/own-function/INSTALL.md#add-a-second-job-without-replacing-the-first).
- For a CSV export and a 100,000-row retry check, follow the steps below.

Review the [registry item](https://github.com/primitivesystemsdev/node-background-worker/blob/7c1dfe0bd1a574bd14fbef3de7f2b1f5f21678d4/registry.json), [demo](https://github.com/primitivesystemsdev/node-background-worker/blob/7c1dfe0bd1a574bd14fbef3de7f2b1f5f21678d4/first-export/demo.mjs) and [app helper](https://github.com/primitivesystemsdev/node-background-worker/blob/7c1dfe0bd1a574bd14fbef3de7f2b1f5f21678d4/first-export/app.mjs). From an npm app root with `tsconfig.json` or `jsconfig.json`, use Bash or Zsh with Node 24.24+ on 24.x and npm 11.

```sh
test ! -e first-export.sqlite &&
mkdir -m 700 first-export &&
npx --workspaces=false --ignore-scripts --yes shadcn@4.24.1 add primitivesystemsdev/node-background-worker/first-export#7c1dfe0bd1a574bd14fbef3de7f2b1f5f21678d4 --yes &&
node first-export/demo.mjs
```

Keep both checks. If the app already has a database or a directory with those names, stop and inspect it. Shadcn copies seven files without adding dependencies, app scripts or a nested package. The demo checks a 100,000-row CSV offline. Keep `first-export/first-export.sqlite` private.

For a restart, replace the last line with `node first-export/demo.mjs --request-only`. After `pending`, run `node first-export/demo.mjs --finish` from a new terminal in the app root. Expect `succeeded` and 2,377,880 bytes. A retry returns the same receipt.

To queue your own export, run these commands from the app root. Use a fresh ID for a different request.

```sh
node first-export/app.mjs request weekly 2026-11 &&
node first-export/app.mjs status weekly 2026-11
```

After you see `pending`, return to the same app root in a second terminal. On macOS or Linux with local hard link support, finish the export and save it.

```sh
node first-export/app.mjs status weekly 2026-11 &&
node first-export/app.mjs work weekly &&
node first-export/app.mjs save weekly 2026-11 weekly.csv
```

Look for `first-export/weekly.csv`. If you lose the reply, check for that file first. The save command only writes to a new name.

If the status looks wrong, check for a second database. Running `worker.mjs` directly from the app root can create an unignored `first-export.sqlite` there. The helper stops if it sees that file.

In a trusted local Node.js or Next.js app, import `requestCsv` and `csvStatus` from [the helper](https://github.com/primitivesystemsdev/node-background-worker/blob/7c1dfe0bd1a574bd14fbef3de7f2b1f5f21678d4/first-export/app.mjs). Return HTTP 202 for a pending receipt. Keep the worker in a separate process on the same persistent disk. For multiple users, [check who owns the request before serving it](https://github.com/primitivesystemsdev/nextjs-background-jobs).

## What if the request is a file upload or a webhook?

Pick an ID that survives the next attempt. Keep it separate from the check that a caller can see the result.

- **An Excel workbook** can change under the same filename. [Reconcile orders and deliveries](../examples/workbook-receipts/README.md) from the saved bytes in a separate process. Use trusted files up to 180 KiB. Keep the original bytes for retries.
- **A CSV import into SQLite** needs a separate receipt for the database write. [Stop after validation](../examples/csv-import-worker/README.md) or [resume a large file after 500 records](../examples/csv-import-worker/stream/README.md). A worker can finish while the app still has rows to save.
- **A CSV upload** can arrive with a different filename or multipart boundary. The [Fastify route](../examples/fastify-report/README.md#upload-a-csv-from-a-form) hashes the file bytes and scopes the job to the signed-in owner. Try a second upload with a new filename. You should get the same report.
- **A completed GitHub Actions job** already has a delivery ID. The [webhook receiver](../examples/workflow-job-report/README.md) saves the step timings and exits. Drop its reply, run the worker and read the slowest step before redelivering the event.

The upload and webhook examples use a local queue. To pick up their later requests automatically while a terminal stays open, run the [foreground worker](../examples/own-function/README.md#keep-a-worker-running-in-a-terminal) beside the generated directory.

## Queue a report from a React Router action

[Create a React Router 8 app](../examples/react-router-worker/README.md) that suggests text colors for a palette. A single contrast check fits a normal request. Finding the nearest replacement across many pairs takes more work.

With the sample palette, queue a report and bookmark its URL. Stop the dev server, run `npm run work` once and restart the app. The bookmark should show 22 proposed changes. Submit the same palette from the original browser. With no other work waiting, the next worker should return `idle`.

Using Epic Stack? [Pick a stock level](https://primitivesystemsdev.github.io/examples/stock/) and try the local worker with the downloaded calculation. In the [full app](https://github.com/primitivesystemsdev/epic-stack-with-primitive/blob/1f20cf6b0897892623cc7aa2791b94a9e1c6dd5f/README.md#try-it-locally), stop the dev server after saving the request. Finish the job in another process and sign back in to see the result.

## Run a monthly export in Solid 2

[Review the template in our fork](https://github.com/primitivesystemsdev/templates/tree/34c78357d8407b1ba05752ef53b03aeabf210e5d/solid-v2/with-background-job). You can use this revision while [the upstream proposal](https://github.com/solidjs/templates/pull/375) is under review. Use Node 24.24+ on 24.x and pnpm 10.14.0 in a directory where you can create a new app.

```sh
mkdir monthly-report && cd monthly-report &&
pnpm dlx degit@3.10.1 'primitivesystemsdev/templates/solid-v2/with-background-job#34c78357d8407b1ba05752ef53b03aeabf210e5d' . &&
pnpm install --frozen-lockfile --ignore-scripts &&
pnpm setup:worker &&
pnpm dev
```

1. Open the local URL. Choose November 2026, click **Save or check** and close the tab while the export is pending.
2. In another terminal in `monthly-report`, run `pnpm worker`. It saves the file in SQLite and exits. Run it again to see `idle`.
3. Reopen the app in the same browser session. Pick November again and click **Save or check**. **Download CSV** returns 100,000 rows plus a header, 2,377,880 bytes in all.

Both processes need the same writable directory. The example uses synthetic data and a temporary browser cookie. In a shared app, use the signed-in account and report version to identify the request. Check access again when serving the file.

## Run the worker from Nx Console

If the export finished but Nx still says `pending`, check whether the status target is cached. The database changes even when every source file stays the same.

[Install the four Nx targets](https://github.com/primitivesystemsdev/node-background-worker/blob/9b40acb6a9d32ce93259fdbb5ad2f448a1e483fc/nx/README.md) from a trusted workspace root. The guide checks for an existing project and directory first. Run `csv-request`, `csv-status`, `csv-finish` and `csv-status` in that order. The last status changes to `succeeded`. [Each target runs with caching off](https://github.com/primitivesystemsdev/node-background-worker/blob/9b40acb6a9d32ce93259fdbb5ad2f448a1e483fc/nx/first-export.json) so the result reflects the local SQLite file.

## Keep a worker you can edit

Creating a TanStack Start app? [Include the SQLite worker and a read-only status page](../examples/tanstack-worker/README.md). You can test the export before installing app dependencies.

Using Pi? [Load the extension for one session](../examples/pi-first-export/README.md#use-the-pinned-git-extension), then choose `/first-job` from the slash menu to save one input for your function. Exit Pi and run the worker from a fresh terminal. Choose `/first-export` for the full CSV example with a retry.

For the local starter use Node 24.24+ on 24.x or 26.15.1+ on 26.x and npm 11. Start in a private working directory that has no `first-export` entry. Read the [worker](../examples/first-export/worker.mjs) and [tests](../examples/first-export/worker.test.mjs) before running it.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.27.0 --init &&
cd first-export &&
pwd -P &&
node --test worker.test.mjs &&
node worker.mjs request november 2026-11
```

After `pending`, close the terminal. Open a new one in the printed directory. Check the ID and month with `node worker.mjs status november`. If they match, finish that request and save its CSV on macOS or Linux with local hard link support.

```sh
node worker.mjs work november &&
node worker.mjs status november &&
node save-csv.mjs november 2026-11 november.csv
```

Expect `"status":"saved"` with 100,000 rows and 2,377,880 bytes. If `november.csv` already exists, the command leaves it alone. Choose a fresh name.

The `--workspaces=false` flag keeps npm in the directory you chose. If your app uses npm or pnpm workspaces, choose a destination outside their package patterns. A matching `first-export/package.json` can make the starter a workspace member on the next install. Run the Node commands directly to leave the parent lockfile alone.

Plain `--init` creates a new `first-export` directory with the worker, CSV saver, tests, optional TypeScript job, private package manifest, README, license and Git ignore file. It refuses an existing destination. The SQLite worker uses Node alone. The optional [TypeScript version](../examples/first-export/README.md#try-the-same-export-as-a-typescript-job) uses the public SDK. If you already ran that job, [compare its selected file with the local export](../examples/first-export/README.md#verify-a-saved-run-against-the-local-csv).

Each command runs in a separate process. `work november` runs only that request. Repeating it returns the same saved export. `node worker.mjs work-next` [finds the first pending request](../examples/first-export/README.md#find-a-request-after-the-app-stops) without getting an ID from the app, so it may pick up a different one. With nothing pending, it reports `idle`. [Save a copy and adapt the calculation](../examples/first-export/README.md) before wiring it into your app.

If you save the CSV with a shell redirect, a second `>` can truncate a good file before the job lookup fails. Use `save-csv.mjs` instead. To check a saved file again later, [compare it with its receipt using Python](verify-a-job-output.md).

Prefer GitHub? With Git installed, use `npm exec --workspaces=false --ignore-scripts --yes --package=github:primitivesystemsdev/examples#ac934b0f76a28ca259d6515a854e907b6d9fcb95 -- primitive-first-worker --init` for the same starter from source.

### Save a CSV from an older starter

Keep the original `first-export/` directory. The CSV and receipt live in its `first-export.sqlite`. You can use the new helper without replacing the worker or running setup again. We checked databases from 0.1.1 on Node 24.24 and from 0.26.0 on Node 24.24 and 26.15.1.

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x on macOS or Linux. Keep the directory private on a local disk that supports hard links. From that directory, check your request.

```sh
node worker.mjs status november
```

Use your original ID and month throughout. For this example, check for `november` and `2026-11`.

- **Succeeded.** The report is ready to save.
- **Pending.** If you want to finish it and no worker is running, run `node worker.mjs work november`. Check the status again.
- **Error or a different month.** Stop and check the directory and original request.

Review [the helper at the pinned commit](https://github.com/primitivesystemsdev/examples/blob/ac934b0f76a28ca259d6515a854e907b6d9fcb95/examples/first-export/save-csv.mjs). Save the raw file outside the project. Set `SAVE_CSV` to its absolute path in Bash or Zsh. On Linux you can use `sha256sum` if `shasum` is unavailable.

```sh
SAVE_CSV="$HOME/Downloads/save-csv.mjs"
shasum -a 256 "$SAVE_CSV"
```

Continue only if the SHA-256 is `f19d7228887bc7f0c3e4beb95cd882861f73a5bd1f3577ca461049618421f249`. From the same directory as the database, choose a new filename.

```sh
node "$SAVE_CSV" november 2026-11 november.csv
```

Expect `"status":"saved"`. The command checks the saved month, file size and SHA-256 before writing. If an earlier redirect left an empty `november.csv`, choose a fresh name such as `november-2.csv`. If you lose the reply, look for the file before trying again.

## Would a worker thread be enough?

From the examples repository root, use [the same CSV calculation](../examples/first-export/preview.mjs) twice. The first run stays on the main thread. The second starts a worker thread, waits for it to load and sends back the whole CSV. Neither run saves a request or calls a service.

```sh
node examples/first-export/preview.mjs 100000
node --test examples/first-export/preview.test.mjs
```

First compare `rows`, `bytes` and `sha256`. Both runs should produce 100,000 data rows and 2,377,880 bytes with the same digest.

Then compare `timerWaitMs`. This is how long the main thread took to answer a 1 ms timer scheduled just before the calculation. A shorter wait can matter to another customer using the app, even if the file takes longer to build. The timer can fire before the CSV comes back. Check `startupMs` and `roundTripMs` as well to see what starting a thread and returning the file cost. Repeat the test under typical load.

If keeping the app responsive is enough, a thread may solve the problem. If you already promised the customer a file, stop the process after accepting the request and run the pickup test below. A thread stops with its process.

## Will the job finish if the customer never retries?

Pause the worker, submit an export and close the client after the server accepts it. A new worker should find the pending job on its own. Repeating the request first can recreate a missing job and make the test pass.

From the root of this checkout, try the [SQLite worker](../examples/first-export/worker.mjs) with Node 24.24+ on 24.x. It needs no packages or network access.

```sh
node --test examples/verify-pickup.test.mjs
```

Expect four passing tests. Each command runs in a separate process against a temporary SQLite database. The [first check](../examples/verify-pickup.mjs) reads the saved bytes before retrying. The three controls prove the check catches a lost request, a wrong file and extra work queued by a retry.

To test your own worker, adapt the [four functions](../examples/verify-pickup.test.mjs) in a disposable test project. Use a fresh store, synthetic input and a known result digest. Let the submitting process exit before pickup. Give the worker the store location and leave it to discover the job ID. For an HTTP API, save the original status URL and read it before repeating the POST.

This checks the final file and number of saved results. Two processes could still repeat the calculation. Test external effects such as sending email separately.

With NestJS, [finish one approved invoice from a standalone command](../examples/invoice-nest/README.md). It checks the original request, runs just that ID and closes the app even if the calculation fails.

Using Croner? [Recover both 1 a.m. reports after a worker restart](../examples/hourly-reports/README.md). Each report has its own UTC end time, even when the same hour appears twice on the clock.

Using node-cron? [Recover two invoices after both `execute()` calls reject](../examples/invoice-node-cron/README.md). Run `npm run handoff` in the example, close the terminal and check which requests reached SQLite before running either job.

## See what happens when the worker stops

[Rewind to the crash](https://primitivesystemsdev.github.io/examples/retry/) and run both retries in your browser. Download one CSV and check its hash. To count the actual SQLite records, run the check below.

With Node 24.24+ on the 24.x line, run this from the examples checkout. It needs no packages, network or account.

```sh
node examples/check.mjs
```

The [worker](../examples/worker-crash.mjs) commits a CSV to SQLite and exits with code 42 before acknowledging the write. The retry exits with code 0. [The check](../examples/check.mjs) repeats the experiment with a different request ID on retry.

| Request ID on retry | Saved records | Rows per CSV |
| --- | ---: | ---: |
| Same | 1 | 100,000 |
| Changed | 2 | 100,000 |

Both experiments print the same file hash. Counting records catches the duplicate. This is a local crash after commit. The next step tests the web request.

## Pick an app

- **Next.js** — [Run the private CSV app](nextjs.md#try-the-private-csv-app-locally). Recover the receipt after a restart and check that another owner cannot download the file.
- **Slack Bolt for Python** — [Run a slash command after the bot stops](../python/slack_stock/README.md). Ask for progress with a fresh command from the same workspace and user.
- **Streamlit** — [Queue a forecast and stop the app](../python/README.md#can-a-streamlit-forecast-finish-after-the-tab-closes). A new tab can read the answer after a separate worker finishes.
- **marimo** — [Run a saved forecast after closing the notebook](../python/marimo_stock/README.md). Reopening it or moving a slider doesn't approve another calculation.
- **Python PDF reports** — [Generate a PDF with ReportLab after FastAPI stops](../python/forecast_pdf/README.md). Recover the same bytes even if the worker exits before confirming the save.
- **FastAPI** — [Run a local worker in a second terminal](../python/first_worker/README.md#try-it-from-github-with-uv). Stop FastAPI before the calculation starts and reopen the same status URL after it finishes. [Compare an in-process callback](../python/first_worker/README.md#can-fastapi-backgroundtasks-pick-up-the-job) that runs after HTTP 202. [Lose the reply and reopen SQLite](../python/README.md#reproduce-the-lost-reply-offline). Run `python3 -B python/test_forecasts.py` on Python 3.11+ with SQLite. Two identical requests produce one accepted operation. [Poll after HTTP 202](../python/README.md#how-do-i-poll-after-fastapi-returns-202) without submitting again.
- **Hono** — [Start a capacity report](../hono/README.md#try-it-locally). At 70 requests a minute the simulation reports 1,036 overloaded days and a peak backlog of 281.
- **SvelteKit** — [Submit a saved plan from a form](../sveltekit/README.md). See how a second tab gets a conflict and the original tab can still recover its plan.

These exercises simulate the hosted service. The Node apps download dependencies during setup. The Python command uses the standard library.

Building a Solara dashboard? [Reopen a forecast after a server restart](../python/README.md#how-can-a-solara-app-resume-a-forecast-after-a-restart). The offline demo loses the first reply, recovers the saved request and checks a simulated result without starting a second forecast.

If you maintain an internal developer portal, [offer the CSV exercise in Backstage](../examples/backstage/README.md). Let a teammate choose whether the worker should stop before or after saving the file.

## Choose where the job runs

Use a worker you already operate if it meets the delivery deadline. Keep jobs that need network access, a live database or native binaries on a [runtime that supports them](compare.md).

A [Primitive Systems job](https://primitivesystems.dev/docs) can run a bounded TypeScript calculation after your web process stops. Read the source data in the app. Send at most 256 KiB of non-sensitive JSON, use pure JavaScript dependencies and allow for a [one-hour limit per attempt](https://primitivesystems.dev/limits). Verify authorization again when someone requests the result.

Using Node 24.24+ on 24.x or 26.15.1+ on 26.x and npm 11 in Bash or Zsh, check the original JSON bytes before a parser can round this synthetic ID.

```sh
printf '%s' '{"orderId":9007199254740993}' | npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.26.0 --check-input
```

Expect exit 1. If your schema accepts string IDs, quote the digits and try again. Exit 0 reports byte counts. From a checkout, pipe the same input to `node examples/first-worker.mjs --check-input`. This command uses the [job input checker](check-job-input.md) and also flags integers outside JavaScript's safe range, even if they round-trip. It accepts one synthetic value on stdin and never saves or submits it.

[Check the earliest delivery deadline](plugins.md#can-one-worker-finish-in-time) before choosing a worker. If you lost a submission reply, look up the saved request first. Repeat the same target, input and key only when starting the job late would still be safe.

To see a real hosted run without deploying a job, review the [optional `--run-free-sample` command and its cleanup steps](hosted-export.md#try-the-export-without-cloning-the-repo). It sends fixed synthetic data and uses shared trial capacity. Get approval before running it. To use your own job, start with the [offline TypeScript preview](validate-typescript.md) and [check the cost](nextjs.md#check-cost-before-deployment) before deployment.
