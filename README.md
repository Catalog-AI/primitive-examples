# Primitive Systems · TypeScript background jobs for web apps

**Already sent a request?** [Reopen the November export](#reopen-the-november-export) or [confirm your function or invoice](docs/first-worker.md#did-my-request-save) in the original queue. Don't resubmit.

A CSV export takes 90 seconds. Your endpoint times out after 10. [How does the customer get the file after closing the tab?](https://primitivesystemsdev.github.io/examples/where/#report)

Save the request and its owner before returning HTTP 202. A separate worker builds the file. When the customer comes back, check ownership before returning the status or the download.

## Close the terminal before your CSV is ready

Keep your existing queue if it meets the deadline. For a first worker, try SQLite if both processes can write to the same private, persistent disk on one machine. Otherwise [check where the job can run with `--where`](docs/first-worker.md#where-should-a-90-second-report-run).

This [single-user example](examples/first-export/README.md) runs quickly with synthetic data. Use Node 24.24+ on 24.x or 26.15.1+ on 26.x and npm 11 on macOS or Linux with local hard links. Start in an empty private folder outside your app. npm downloads the CLI. No account needed.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.33.0 --init >/dev/null &&
cd ./first-export &&
pwd -P
```

If setup fails, stop. [Get help with the CSV example](https://github.com/primitivesystemsdev/examples/issues/new?template=worker-example.yml&example=README%20-%20November%20CSV). Describe only the sample. Don't paste terminal output or repeat a request.

On success, keep the path printed by `pwd`. Review [the worker](examples/first-export/worker.mjs) and [CSV saver](examples/first-export/save-csv.mjs), then save once.

```sh
node worker.mjs request november 2026-11
```

Expect `{"id":"november","month":"2026-11","status":"pending"}`. Close the terminal.

### Reopen the November export

Even if you missed the reply, open a new terminal in the original `first-export/`. Check `pwd -P` against the saved path and verify the disk holding `first-export.sqlite`. Another queue can have the same ID and month.

```sh
node worker.mjs status november
```

Check the ID (`november`) and month (`2026-11`). Stop on errors or a mismatch. If the status is `succeeded`, go straight to the download. Run this only for `pending` with no active worker.

```sh
node worker.mjs work november
```

Lost the reply? Check status again. Once the status is `succeeded`, the CSV is in SQLite. Save it as a file and read the first two lines.

```sh
node save-csv.mjs november 2026-11 november.csv &&
head -n 2 november.csv
```

Expect a `saved` receipt for 100,000 data rows and 2,377,880 bytes, then the header and `alice,2026-11,0,0`. The file has 100,001 lines including the header. The saver verifies the month, size and SHA-256. If the file exists, use a fresh name for another copy.

[See how Express returns 202 and serves the CSV](examples/express-export/README.md#keep-the-worker). With Node alone, [finish a forecast after the caller exits](worker-pilot/where/README.md#can-the-report-survive-a-restart) and [check a standalone copy](worker-pilot/where/README.md#no-shared-disk-in-production).

**Just exploring?** [`--where --demo`](examples/first-worker-package/README.md#where-should-a-90-second-report-run) suggests `local_worker` for a sample report. [`--json`](examples/first-worker-package/README.md#test-a-crash-without-creating-a-project) simulates a crash and retry. Reusing the ID saves one record. Changing it saves two. Neither demo keeps a queue.

[Save a report from a SvelteKit form](examples/own-function/sv/README.md#start-a-fresh-app) and read it after a restart. If your app and worker share a persistent disk, [add a CSV worker to Nuxt 4](examples/first-worker-package/nuxt/README.md).

No persistent disk? [Try a private hosted export](https://primitivesystems.dev/try) with synthetic data on shared capacity. Using the CLI? [Choose whether to keep the CSV](docs/hosted-export.md#try-the-export-without-cloning-the-repo) before you start. If the reply went missing, [check what you have](docs/hosted-export.md#keep-the-csv-or-recover-a-lost-reply) without launching another job.

[Pick a skill for your coding agent](https://primitivesystemsdev.github.io/examples/skills/) · [Use your own function](examples/first-worker-package/README.md#run-a-function-from-your-app) · [Start with Python](python/first_worker/README.md#run-a-batch-without-http)

## Run your first background job

Already tried to save `demo-1`? Skip setup and `request`. [Confirm it in the original folder](#finish-the-invoice-from-a-new-terminal).

Save an invoice in one terminal and finish it in another. The app and worker must share a persistent disk. Use Bash or Zsh in an empty private folder outside your app. [Review the starter](examples/first-worker-package/README.md#run-your-first-typescript-job) before running it.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.33.0 --init --example &&
pwd -P
```

Stop on error. Keep the printed path. From that folder, review the report, input and job definition.

```sh
cat invoice-worker/report.mts invoice-worker/sample.json invoice-worker/first-job/job.json
```

The input is `[50, 75, 125]` in cents. Keep `sample.json` unchanged, including the final newline. Save once.

```sh
node invoice-worker/first-job/worker.mjs request demo-1 --input-file invoice-worker/sample.json
```

Expect `pending`. Even if you missed the reply, close the terminal and check the saved job.

### Finish the invoice from a new terminal

Open a new terminal and return to the path you saved. Replace the example path below.

```sh
cd '/path/printed/by/setup' &&
pwd -P
```

Make sure the two paths match. Another folder's queue can hold the same ID and input, and the commands below can't tell you it's the wrong queue.

Check the saved job. `confirm` compares the ID, input and job definition without submitting work or running the report.

```sh
node invoice-worker/first-job/worker.mjs confirm demo-1 --input-file invoice-worker/sample.json
```

Check the ID first. If it is missing or differs from `demo-1`, stop. Otherwise read the JSON `status` before you run anything else.

| Reply | Next step |
| --- | --- |
| `pending` | Run `work-checked` if no other worker is running. |
| `succeeded` | Skip to `result-checked`. |
| `conflict` | Stop, even though the exit code is 0. The input or job definition differs. |
| Any other status or error | Stop and don't submit again. [Check the original folder and file](docs/first-worker.md#did-my-request-save). |

For `pending`, finish this one job. The command runs `report.mts` with your permissions.

```sh
node invoice-worker/first-job/worker.mjs work-checked demo-1 --input-file invoice-worker/sample.json
```

If it fails or you lose the reply, make sure the worker has stopped and run `confirm` again. The answer may already be on disk. After `succeeded`, read the result.

```sh
node invoice-worker/first-job/worker.mjs result-checked demo-1 --input-file invoice-worker/sample.json
```

Expect `{"count":3,"total":250}`. The result stays on disk, so you can run this last command again after a restart. In a real app, keep a sum this small in the request and use a worker for longer calculations.

**Have an older `invoice-worker/`?** Keep its worker and queue together. A newer CLI doesn't update them. Workers generated before 0.26.0 don't accept `--input-file`. On 0.20.0 through 0.25.x, use `< invoice-worker/sample.json` instead of `--input-file invoice-worker/sample.json`. For earlier versions, [check the request with the original worker](docs/first-worker.md#did-my-request-save).

**Stuck on a step?** [Tell us where you stopped](https://github.com/primitivesystemsdev/examples/issues/new?template=worker-example.yml). Use the sample and leave out private data. You don't need to run the request again to open an issue.

### Compare the invoice for a serverless host

This step is optional. After `demo-1` succeeds, keep `sample.json` unchanged and [compare a standalone copy on your machine](examples/first-worker-package/README.md#compare-the-invoice-before-choosing-a-host). Read the three staged files first, because the comparison runs the code with your permissions. It checks for the same 23-byte answer and uploads nothing. [Uploading code and spending credit on a run](docs/first-worker.md#decide-whether-to-move-this-calculation) need separate approvals.

A [hosted Primitive job](https://primitivesystems.dev/) has no outbound network access or native binaries. If your job calls an API, reads a database or runs a native binary, [compare runtimes](docs/compare.md).

For a longer example, [run a stock forecast locally](examples/first-worker-package/README.md#forecast-stock-for-a-serverless-app) and [read a saved forecast in Next.js](examples/bring-a-job/FORECAST.md). You can also [stage your own function](examples/first-worker-package/README.md#take-a-finished-calculation-to-a-serverless-app). If its result is in a second worker such as `first-job-v2/`, [stage and compare that queue](docs/first-worker.md#stage-and-compare-a-named-worker). If it needs more than 30 seconds, [set the timeout before staging](examples/first-worker-package/README.md#stage-a-job-that-takes-over-30-seconds).

### Pick a different first example

[Find your framework or host](docs/first-worker.md#where-will-the-worker-run). Keep an existing worker if it meets your deadline.

- **Your Node.js function.** [Finish a request with your own code](examples/first-worker-package/README.md#run-a-function-from-your-app), then [return 202 from your route](docs/first-worker.md#return-202-from-a-node-route). You can [set a deadline for one job](examples/first-worker-package/README.md#run-one-approved-job-with-a-deadline) or [check a report that keeps failing](examples/first-worker-package/README.md#if-a-report-keeps-failing). For Hono, [try the stock forecast](examples/hono-forecast/README.md).
- **The invoice over HTTP.** After reviewing the generated route and its tests, run `node --test invoice-worker/route.test.mjs` in the original folder. [Test the handler and recover a lost reply](docs/first-worker.md#recover-a-lost-http-reply), then [connect it to your app](docs/first-worker.md#serve-the-invoice-from-your-app). For strict TypeScript, keep [`route.d.mts`](examples/invoice-job/README.md) beside `route.mjs`.
- **Python.** [Approve a timesheet and finish it from a second terminal](python/first_worker/README.md#run-a-batch-without-http) with Python 3.11+ and SQLite.
- **FastAPI.** [Start a worker before the first request](https://github.com/primitivesystemsdev/fastapi-background-worker/blob/2aa8d445c257147364a481c7a9cef789ef5ee0c9/README.md#start-the-worker-before-the-request) in the [starter](https://github.com/primitivesystemsdev/fastapi-background-worker), [add a worker to yours](python/first_worker/README.md#add-a-worker-to-an-existing-fastapi-app) or [keep the Full Stack FastAPI Template's sign-in](python/first_worker/full-stack-fastapi.md). You can also [compare BackgroundTasks with a saved request](worker-pilot/fastapi/README.md#compare-backgroundtasks-with-a-saved-request).
- **GitHub CLI.** [Start a worker before the first request](docs/first-worker.md#start-a-worker-before-the-first-request), [recover a lost reply](docs/first-worker.md#recover-a-lost-reply-with-github-cli) or [try your TypeScript function](docs/first-worker.md#try-your-function-before-setup) with the [project skill](docs/plugins.md#try-a-typescript-function-with-github-cli).
- **Longer calculations.** [Set a deadline for one pickup](docs/first-worker.md#run-a-15-minute-calculation).
- **Your editor.** Use [VS Code or Neovim](examples/own-function/editor/README.md), [Zed](examples/own-function/zed/README.md) or [IntelliJ IDEA](examples/own-function/jetbrains/README.md).
- **Node.js without npm.** [Save a report from a ZIP](examples/own-function/quick-report.md) and read it from a new terminal.
- **TanStack Intent.** [Preview the packaged forecast guide](examples/first-worker-package/README.md#try-the-packaged-guide-with-tanstack-intent).
- **Browser only.** [Crash a worker after it saves a CSV](https://primitivesystemsdev.github.io/examples/retry/) and count the records after each retry.

## Add a worker to your app

The `./invoice-worker/...` paths belong to the trial. The app guides below use your app's own directory, where `first-job/` is a different worker with its own queue.

In a pnpm workspace, [start in the package that owns your function](docs/first-worker.md#save-and-finish-one-request). That keeps the queue beside the app and lets the shell read the right input file.

| Starting point | Next step |
| --- | --- |
| TypeScript or JavaScript | [Wrap a pure function](docs/first-worker.md#save-and-finish-one-request) · [Submit it from your server](docs/first-worker.md#queue-it-from-your-server) · [Set a deadline for one report](docs/first-worker.md#run-a-15-minute-calculation) · [Keep the worker running](docs/first-worker.md#keep-the-worker-running-beside-your-app) |
| Netlify Functions | [Save a forecast receipt in Blobs](examples/netlify-forecast/README.md) and check it after the function exits. Test the lost reply locally. |
| Render | [Keep the invoice queue on a private service and recover it from your web app](examples/invoice-job/render/README.md) · Requires a paid service and disk |
| Docker Compose | [Keep the queue when a worker container is replaced](examples/invoice-job/compose/README.md) · [Make an HTTP request and read it from a new container](examples/invoice-job/compose/HTTP.md) |
| node-cron | [Check what was saved when the scheduler loses both replies](examples/invoice-node-cron/README.md) |
| NestJS | [Finish one approved invoice from a standalone command](examples/invoice-nest/README.md) |
| tRPC | [Check a lost mutation reply and handle a conflict in the same HTTP batch](examples/invoice-trpc/README.md) |
| Node API | [Return 202 and check the owner](examples/invoice-job/route.md) · [Recover a lost reply with curl, no checkout needed](examples/invoice-http/README.md#try-it-with-curl) · [Generate a client](examples/invoice-openapi/README.md#generate-a-typescript-client) |
| Angular SSR on Node | [Submit a stock forecast from a component and check it after a restart](examples/angular-forecast/README.md) |
| Vike with Hono | [Stop the dev server after HTTP 202 and finish the invoice in a worker](examples/invoice-vike/README.md) |
| Self-hosted Next.js | [Use an App Router session](https://github.com/primitivesystemsdev/nextjs-background-jobs/tree/252a358b18f5346c09556f6f464fc6f1e6b8592c/invoice/next) or [start a private export](https://github.com/primitivesystemsdev/nextjs-background-jobs) |
| Export invoice counts from Django admin | [Try the two-payment example](https://github.com/primitivesystemsdev/examples/releases/tag/django-billing-csv-868d479b) or [add the action to a development project](python/django_billing/CSV.md#use-a-development-copy-of-billing). The worker leaves other jobs pending. |
| Django billing app | [Match two customers' approved invoice batches on one worker](python/django_billing/README.md) · Keeps your existing task backends |
| Django Tasks | [See when a task blocks your view (47 KiB ZIP)](https://github.com/primitivesystemsdev/examples/releases/tag/django-request-434a48f0) · [Use it beside `manage.py`](python/django_invoice/README.md#connect-an-existing-development-project) · [Queue and read a match from Django admin](python/django_invoice/admin_report.md) |
| FastAPI | [Add a worker to a signed-in app](python/first_worker/README.md#add-a-worker-to-an-existing-fastapi-app) · [Verify the wheel](python/first_worker/README.md#start-from-one-verified-wheel) · [Create an editable Python worker](python/first_worker/README.md#create-an-editable-project) |
| Plop or Turborepo | [Create a CSV worker from your existing generator menu](https://github.com/primitivesystemsdev/node-background-worker/blob/7aed45cb8a4a59ef377959790ce8d8c81bcd7170/PLOP.md) |
| New project | [Clone the Node template](https://github.com/primitivesystemsdev/node-background-worker) · [Use shadcn](examples/own-function/README.md#install-the-report-in-an-existing-app) · [Install an agent guide](docs/plugins.md#build-a-first-csv-export-worker) |

For a managed job, [try a free hosted export](docs/hosted-export.md#try-the-export-without-cloning-the-repo) with synthetic data. To [move a saved report to a hosted worker](examples/own-function/README.md#run-the-same-report-on-primitive), compare the result locally before approving a run. Custom [SDK jobs](https://github.com/primitivesystemsdev/typescript-sdk) use credit. Send up to 256 KiB of non-sensitive JSON and allow [up to one hour per attempt](https://primitivesystems.dev/limits).

<details>
<summary>Test your own function before connecting it</summary>

From this checkout, use Node 24.24+ on 24.x to [compare a saved request with a direct call](examples/own-function/README.md). No install or account required.

```sh
node --test examples/own-function/worker.test.mjs
```

For a new version of your calculation, [keep the previous queue and create a new one](docs/first-worker.md#run-an-edited-or-second-function). [Check ownership on every download](examples/own-function/README.md#serve-a-report-from-a-node-app). You can also [replay a CSV retry without cloning](docs/first-worker.md#try-a-worker-without-cloning-this-repository) or [compare interactive sandboxes](https://primitivesystems.dev/blog/primitive-vs-agent-sandboxes).

</details>

[Agent quickstart](AGENTS.md) · [Versioned examples feed](https://raw.githubusercontent.com/primitivesystemsdev/examples/main/feed.json) · [Next.js recovery](nextjs/README.md) · [Workload comparison](docs/compare.md) · [Agent plugins](docs/plugins.md) · [MPP checks](mpp/README.md)

## Which example should I run?

| Goal | Start here |
| --- | --- |
| Will a saved report still match if I move it to an SDK job? | [Compare one completed request locally](examples/own-function/README.md#would-the-sdk-job-return-the-same-result-for-a-saved-request) without submitting a job or changing the queue. |
| Does my second TypeScript worker's result match a standalone copy? | [Stage and compare `first-job-v2/`](docs/first-worker.md#stage-and-compare-a-named-worker) on your machine before deciding whether to deploy. |
| Finish a CSV export in Replit after closing Shell | [Save a request and pick it up in a new Shell or a manual workflow](docs/mcp-clients.md#replit-agent) |
| Which invoices could a payment cover? | [Check a CSV for two ways to match the same amount](examples/csv-import-worker/README.md#which-invoices-could-one-payment-cover) · Save the input and recover the answer after a timeout |
| Build a Node.js worker without a framework | [Create a SQLite export worker from the terminal](docs/first-worker.md#keep-a-worker-you-can-edit) · [Inspect the code](examples/first-export/worker.mjs) |
| Will an accepted job finish without a client retry? | [Test pickup in a fresh process before submitting again](docs/first-worker.md#will-the-job-finish-if-the-customer-never-retries) |
| Queue a TypeScript function from Pi and run it after exit | [Load two commands from a pinned Git commit](examples/pi-first-export/README.md#use-the-pinned-git-extension) or [use the local checkout](examples/pi-first-export/README.md#try-it-in-an-empty-project) |
| Start a worker in a dev container | [Open the template](https://github.com/primitivesystemsdev/node-background-worker) · [Generate it locally](examples/devcontainers/README.md) |
| Start a background worker in React Router 8 | [Queue a palette contrast report, stop the server and reopen the finished report](examples/react-router-worker/README.md) |
| Can I start a job if one service is down? | [Check a partial BFFGen response before planning a vehicle load](examples/bffgen-load/README.md) |
| Retry a Meteor Method after a disconnect | [Queue a delivery route, stop Meteor and recover the shortest trip](examples/meteor-routes/README.md) |
| Finish an export after closing a Solid 2 tab | [Set up the monthly CSV app and run its worker in another terminal](docs/first-worker.md#run-a-monthly-export-in-solid-2) |
| Is my local queue empty? | [Count pending and completed jobs on macOS from the terminal or Raycast](examples/queue-status/README.md) |
| Run a worker from Nx Console | [Read current SQLite status after each step](docs/first-worker.md#run-the-worker-from-nx-console) |
| Check a CSV export after a lost 202 | [Run a GET-only Bruno collection against the restarted Express API](examples/express-export/bruno/README.md) |
| Finish a CSV while Express is stopped | [Save a request, run the SQLite worker, then download after restart](examples/express-export/README.md) |
| Check an Excel workbook in the background | [Match orders to split deliveries after the workbook is replaced](examples/workbook-receipts/README.md) |
| Did a GraphQL mutation run after a 504? | [Recover a cut plan with Apollo Client and a separate worker](examples/graphql-cut-plan/README.md) |
| Process an upload in Fastify 5 | [Save a JSON manifest](examples/fastify-report/README.md) or [accept a multipart CSV](examples/fastify-report/README.md#upload-a-csv-from-a-form) and download the report after restart |
| Queue a report from a Probot handler | [Distinguish a redelivery from closing the same issue again](examples/probot-webhook/README.md) |
| Move a GitHub webhook report out of the request | [Save a completed workflow job and find the slowest steps after the receiver exits](examples/workflow-job-report/README.md) |
| Handle Shopify price changes in a React Router app | [Retry a product update and run a separate Node worker](examples/shopify-price-event/README.md) |
| Add a first background worker to a Next.js app | [Start with a private CSV, a retry and a download after restart](https://github.com/primitivesystemsdev/nextjs-background-jobs) |
| Offer a first Node.js worker in Backstage | [Stop a CSV worker, then resume a sales report from its original input](examples/backstage/README.md) |
| Run a marimo notebook calculation after closing the app | [Approve a forecast, stop the server and compare the saved results after a restart](python/marimo_stock/README.md) |
| Generate a PDF in Node after the request ends | Queue a 50-page statement and return the verified PDF from [Express](examples/statement-pdf/README.md#return-the-pdf-after-the-app-exits) or [Next.js App Router](examples/statement-pdf/next/README.md) |
| Can FastAPI and the worker run on different machines? | [Save an invoice report in PostgreSQL and let two workers pick up different jobs](python/postgres_reports/README.md#try-it-with-two-workers) |
| Add a background job to the Full Stack FastAPI Template | Keep CurrentUser and [run on one disk](python/first_worker/full-stack-fastapi.md) or [use the template’s PostgreSQL database](python/postgres_reports/full_stack/README.md) |
| Generate a PDF in a Python background worker | [Approve a forecast in FastAPI and save the original PDF after the worker exits](python/forecast_pdf/README.md) |
| Download an invoice PDF after the FastAPI app stops | [Render the file once and check access on every download](python/first_worker/README.md#download-a-saved-invoice-pdf) |
| Run a forecast after Gradio stops | [Queue one calculation, restart Gradio and change the margin without rerunning it](python/gradio_stock/README.md) |
| Keep a Shiny for Python dashboard responsive | [Change an order while a worker simulates 100,000 months of demand](python/shiny_stock/README.md) |
| Resume a forecast in a Solara app | [Recover a missing receipt after restarting the dashboard](python/README.md#how-can-a-solara-app-resume-a-forecast-after-a-restart) |
| Export selected rows from Django admin | [Submit after commit and recover a lost reply](python/stock_reports/README.md). Download a CSV or [make an Excel workbook with django-import-export](python/stock_reports/EXCEL.md). [Get the 30 KB demo](https://github.com/primitivesystemsdev/examples/releases/download/django-stock-b80dc26a/django-stock-reports.zip). |
| Two result rows came back for two forecasts, but one forecast is missing | [Check overlapping SQLite exports with Nushell](python/nushell_receipts/README.md) |
| Run a Python function outside an HTTP request | [Save a stock forecast, approve it and run it in another process with Python and SQLite](python/first_worker/PROJECT.md#run-the-worker-without-http) |
| Find unfinished Flask exports after a restart | [List pending revisions, submit from the CLI and serve a private CSV](python/README.md#how-can-flask-return-202-before-the-worker-starts) |
| Add the first worker to a FastAPI app | [Run your own Python function](python/first_worker/README.md#run-your-own-function) or [pick up a stock forecast after FastAPI stops](python/first_worker/README.md) |
| Show job progress in FastAPI | [Compare polling, SSE and WebSockets on the same saved forecast](python/forecast_events/README.md#polling-sse-or-websockets-for-job-progress) |
| Will a FastAPI background task survive a crash? | [Restart FastAPI in the browser](https://primitivesystemsdev.github.io/examples/fastapi/) · [Test both apps with one Python file](worker-pilot/fastapi/README.md#run-it-without-cloning) · [Recover a lost reply](python/README.md#do-fastapi-backgroundtasks-survive-a-server-restart) · [Poll after 202](python/README.md#how-do-i-poll-after-fastapi-returns-202) |
| Download a report after a Discord interaction expires | [Queue a standings calculation and collect the CSV with a fresh slash command](examples/discord-report/README.md) |
| Start a Telegram bot and worker together | [Simulate a lunch rush and collect the CSV after a restart](examples/telegram-worker/README.md) |
| Start a worker from a Slack command | [Compare two stock levels with Bolt for Python and read the private result after restart](python/slack_stock/README.md) |
| Can PraisonAI check my job after the original caller exits? | [Install a read-only tool and recover a saved invoice in a second process](python/praisonai_worker/README.md) |
| Add a background worker to a Pydantic AI tool in FastAPI | [Approve an invoice match, close the chat and read the result from the app](python/INVOICE-CHAT.md) |
| A Pydantic AI chat needs a long calculation | [Run a deferred tool in a separate Python worker](python/CHAT.md) or [resume a paused chat after approval](python/CHAT.md#resume-the-same-chat-after-approval) |
| Start a worker from a SvelteKit form action | [Use `sv create` to add a local invoice worker](examples/own-function/sv/README.md#start-a-fresh-app) or [recover a saved reorder plan after restart](sveltekit/README.md) |
| Close an Expo Web tab while a CSV is pending | [Save the request in Expo Router and finish it in a local Node process](docs/first-worker.md#finish-a-csv-after-closing-an-expo-web-tab) |
| Generate a TanStack Start app with a first worker | [Finish a local CSV after restart and check its status page](examples/tanstack-worker/README.md) |
| Start a job from a TanStack Start server function | [Recover a dropped reply and reload the forecast in the same session](tanstack-start/README.md) |
| A Cloudflare Queues consumer runs out of CPU | [Resume a report from a D1 checkpoint and test a failed continuation](examples/cloudflare-queues/README.md) |
| How do I let a Lovable user reopen a report without starting it twice? | [Try a React download button that forgets the file on sign-out](examples/edge-inventory/README.md#check-a-saved-report-in-lovable) |
| How do I add a background job to the Next.js Supabase starter? | [Quote a stock forecast and reopen the result after signing back in](examples/next-supabase-forecast/README.md) |
| Can a Supabase Edge Function collect a report after a tab closes? | [Stage a read-only function and recover the owner’s CSV](examples/edge-inventory/README.md) |
| Where does a Supabase Queues worker put the result? | [Save a report in Postgres and recover a missed acknowledgement](examples/supabase-queues/README.md) |
| Vercel Queues delivered a report ticket twice | [Check a saved CSV and commit one summary](examples/vercel-queues/README.md) |
| A Vercel Workflow lost the receipt for a background job | [Retry the submit and wake a sleeping workflow locally](workflow-devkit/README.md) |
| Two Nitro tasks return the same report | [Save separate SQLite requests and pick up the second after a restart](examples/nitro-reports/README.md) |
| Recover a price audit after a Nuxt restart | [Create a Nuxt app](nuxt/README.md#try-the-failure-locally) and recover a missing reply in the same session |
| Run a background job from an Astro Action | [Start with Create Astro](astro/README.md#try-it-locally) and recover a missing link report without browser JavaScript |
| Add a first worker to a Hono API | [Finish a stock report after the app exits](examples/stock-report/README.md) or [recover a lost SDK receipt](hono/README.md) |
| Keep a CSV out of an LLM tool result | [Request a monthly export and reopen the receipt in another terminal](examples/llm-export/README.md) |
| Let an agent check one job without seeing the result | [Give Codex or Claude Code a status-only MCP tool](examples/mcp-tasks/STATUS.md) |
| Let Mastra wait for an approved report | [Choose between the finished report and just its status](examples/mcp-tasks/mastra/README.md) without giving the agent a submit tool. |
| Return an MCP task while a worker runs | [Use the TypeScript SDK to start, poll and check a local simulation](examples/mcp-tasks/README.md) |
| Finish a report after the MCP client closes | [Save a request and read it later with two standard tools](examples/mcp-tasks/README.md#run-without-the-tasks-extension) |
| Find a worker with shadcn MCP | [Search GitHub for a report worker or an AI SDK approval panel before editing project settings](docs/shadcn.md#search-github-without-changing-the-project) |
| Close the chat while a tool runs in AI SDK React | [Add an approval panel with shadcn and read the saved result after a restart](examples/ai-sdk-chat/README.md) |
| Did the job save when the chat closed? | [Try a lost reply across TanStack AI, MCP and the OpenAI Agents SDK](examples/agent-job/README.md#download-the-example) |
| Check a job after closing a TanStack AI chat | [Approve a forecast, run it separately and read it in a new session](examples/tanstack-ai-forecast/README.md) |
| Check a Genkit job after closing the chat | [Try the 62 KiB example](https://github.com/primitivesystemsdev/examples/releases/tag/genkit-forecast-333a8638) or [read the original job](examples/genkit-approved-forecast/README.md#check-the-original-job) |
| Check a job after an OpenAI Agents SDK run ends | [Restore an approval and read the forecast from a new agent](examples/openai-agents-forecast/README.md) |
| Resume an AgentOS tool in a new session | [Save an approved stock forecast and retrieve it after the call ID changes](examples/agentos-forecast/README.md) |
| Can a Strands agent check a job after the chat ends? | [Approve a forecast in the Python app and read it from a fresh session](examples/strands-forecast/README.md#run-the-whole-example-in-one-command) |
| Check a Strands tool from a new process | [Save a latency report and recover the p95 with a read-only tool](examples/own-function/strands/README.md) |
| Resume a LangGraph.js tool after losing the reply | [Approve a report, recover the pending request and check it from a fresh graph](examples/own-function/langgraph/README.md) |
| Add a long-running tool to Vercel AI SDK 7 | [Approve a simulation and recover its status across chat sessions](ai-sdk-worker/README.md) |
| Which local CSV export can I pick up? | [Check a saved ID and month in Node-RED](node-red/README.md#which-export-needs-attention-after-a-restart) |
| Did a retried worker write twice? | [Import a Node-RED flow to test a lost reply and missing write records](node-red/README.md) |
| Can I get a CSV from a local worker in n8n? | [Compare two stock forecasts using only built-in nodes](n8n/README.md#turn-a-local-stock-forecast-into-a-csv) · [Read a deployed job with the private node](n8n/README.md#build-and-test-without-a-key) |
| Check an existing background job in a Dify workflow | [Branch on the run status and opt in to JSON results](dify/README.md) |
| Check a saved run from a later Langflow conversation | [Load two self-hosted components and try a receipt offline](examples/langflow/README.md) |
| Why does Postgres stay awake when my BullMQ queue is idle? | [Measure idle queries, scheduled starts and abandoned job recovery](examples/bullmq-postgres-idle/README.md) |
| Which Playwright tests flake on more than one run? | [Count flaky runs by project from saved JSON reports](examples/playwright-history/README.md) |
| How many Vitest shards fit my time budget? | [Simulate runner counts from JSON reports and use the plan in Vitest](examples/vitest-shards/README.md) |
| A Payload job waits after another handler finishes | [Compare shared and dedicated runners with a fixed batch](examples/payload-batches/README.md) |
| A PDF changes when a worker retries | [Regenerate 50 pages and recover the first receipt](examples/statement-pdf/README.md) |
| A Graphile Worker job succeeded but displayed an older report | [Reproduce an out-of-order write and guard the current revision](examples/graphile-report/README.md) |
| Keep an Open SaaS request responsive during a calculation | [Run a forecast on a worker thread with Wasp and pg-boss](examples/wasp-forecast/README.md) |
| Decide whether to retry a pg-boss job after a lost HTTP reply | [Roll back a database write, then recover a shipping label](examples/pg-boss-recovery/README.md) |
| The POST timed out before I got a run ID. Can I retry? | [A retry can start the first run](docs/field-guide.md#what-happens-when-the-server-loses-the-response). [Stop after one attempt if a late start is unsafe](queue-bridge/RECOVERY.md#can-i-stop-after-one-uncertain-submission). |
| The plan saved in PostgreSQL but no BullMQ job arrived | [Commit the request with the edit and recover a lost Redis reply](queue-bridge/RECOVERY.md#when-a-plan-edit-must-also-enqueue-work) |
| Urgent BullMQ jobs still wait after adding worker threads | [Compare priority and separate queues with four slots](queue-bridge/RESULTS.md#should-notices-have-their-own-queue) · [Replay two deadlines without Docker](queue-bridge/RESULTS.md#which-bullmq-setups-met-both-deadlines) |
| Did the BullMQ lock expire or was a timer just late? | [Check Redis at the write and measure redelivery](queue-bridge/cpu-period/README.md#did-bullmq-actually-lose-the-lock) |
| Node timers still run late in a container | [Check CPU throttling and compare one or two worker threads](queue-bridge/cpu-period/README.md) |
| How many background workers do I need? | [Try six reports in your browser](https://primitivesystemsdev.github.io/examples/) · [Compare worker counts with a local MCP App](examples/worker-planner/README.md) · [Compare two workers with the estimate](worker-pilot/measure-exports.md) · [Replay your timings with GitHub CLI or npm](docs/how-many-background-workers.md#use-your-own-timings) |
| Can two jobs with different deadlines share a worker? | [Find the interval where required work exceeds available time](worker-pilot/README.md#can-two-job-types-share-a-worker) |
| Should a recurring calculation stay on the worker? | [Compare failed attempts, missing results and monthly costs offline](worker-pilot/README.md) |
| Stop CPU work delaying a BullMQ worker | [Compare inline, threaded and isolated work](queue-bridge/README.md) · [Recover one report after a crash](queue-bridge/RECOVERY.md) |
| Validate one job in an existing TypeScript app | [Check the result, retry settings and local build before sign-in](docs/validate-typescript.md) |
| Check whether a JSON job input will change before submission | [Detect duplicate names, rounded IDs and oversized input offline](docs/check-job-input.md) · [Check a sample in OpenCode](docs/check-job-input.md#check-a-sample-in-opencode) |
| Find the docs, skills, API and payment offer from one domain | [Verify the homepage link and server card with Node](docs/mcp.md#discover-the-docs-endpoint) · [AI Catalog](https://primitivesystems.dev/.well-known/ai-catalog.json) |
| Check runtime limits, SDK fingerprints or retry pricing | [Field guide for a 30-minute export](docs/field-guide.md) |
| Reproduce two writes with the same hash | Run `node examples/check.mjs` offline |
| Catch a wrong file ID before deploying a report | [Exercise the report’s crash and retry locally](#run-the-report-locally) |
| Retry a failed CSV download without losing the last good file | [Save only the bytes that match the job receipt](docs/verify-a-job-output.md) |
| Check for missing rows even when the CSV size and count agree | [Compare ordered records with a private source receipt](docs/csv-completeness.md) |
| Compare a catalog with a shopping feed by SKU | [Check base prices locally and see whether the inputs fit a background job](docs/price-audit.md) |
| Run an approved price report from the browser | [Review a standalone job and check its private CSV against the local result](docs/browser-prices.md) |
| Save a verified price report after a lost reply | [Use the npm SDK without a CLI, check the shop and export receipt, and save once in SQLite](docs/accept-prices.md) |
| Resume an oversized price report | [Preview the part count locally and recover the next unverified part](docs/price-batch.md) |
| Did the customer get the CSV in time? | [Compare execution and delivery time in Jupyter](python/first_run.ipynb) · [Check an existing run from the terminal](python/README.md#did-my-first-export-meet-its-deadline) |
| Verify a real private CSV without a signup | [Check one free export with npm 11](docs/hosted-export.md#try-the-export-without-cloning-the-repo) · [Run the same check with Python alone](python/README.md#verify-a-free-hosted-export-from-python) |
| Continue after a free trial returns HTTP 429 | [Verify write counts offline and report the hosted result separately](docs/hosted-export.md#what-if-the-free-trial-returns-http-429) |
| Recover a Next.js export after a restart | [App Router integration test](nextjs/README.md) |
| Handle a completion webhook before the API response or after a retry | [Next.js, six concurrent deliveries and one PostgreSQL receipt](docs/completion-webhooks.md) |
| Let a customer close the tab and download a report after a deploy | [Next.js SaaS Starter and Postgres proof](saas-starter/README.md) · [Owner-only downloads](docs/private-downloads.md) |
| Run a 20-minute TypeScript job twice a month | [Cloud Run Jobs and Primitive Systems, including a private CSV](docs/typescript-cloud-run-jobs.md) |
| Save a CPU-intensive Node.js calculation to Postgres | [Reject an outdated forecast and let only one of two retries write](docs/inventory.md#save-a-background-job-result-to-postgres) |
| What if my NestJS cron job loses the reply? | [Hand off a packing forecast between two schedulers without an automatic retry](examples/nest-schedule/README.md) |
| What if my worker missed both 1 a.m. hours? | [Recover two hourly reports with Croner and a local TypeScript worker](examples/hourly-reports/README.md) |
| Will a hosted run fit my budget? | [Check the credit reservation against a limit before uploading the job](docs/first-worker.md#check-the-cost-before-uploading-a-job) |
| Recover missed daily reports after a cron outage | [Replay three dated forecasts, lose a reply and check the complete CSV](docs/daily-inventory.md) · [Handle duplicate Vercel Cron requests](docs/daily-inventory.md#how-do-i-call-this-from-vercel-cron) |
| Check a long-running report from GitHub Actions | [Preview an inventory CSV offline, hand off the run ID and verify the result in a later job](examples/inventory-action/README.md) |
| Run a Monte Carlo inventory simulation | [Check 100,000 synthetic months and estimate a longer run](docs/inventory.md) |
| Compare staffing limits in a ProjectForecaster export | [Resume a schedule simulation from the last completed scenario](examples/project-forecast/README.md) |
| Compare a 20-minute job with an existing worker | [Connect one Codex, Claude Code or Cursor project](docs/mcp-clients.md#connect-one-project) or [review personal access for Replit Agent](docs/mcp-clients.md#replit-agent) and check `job_limits` and `estimate_job` |
| Check card prepayment for TypeScript background jobs over MPP | [Verify the offer without a wallet](docs/machine-payments.md) |

The docs MCP is read-only. For a 600-second timeout and two possible attempts, the maximum hold is **$0.132**. A batch of 300 attempts billed at 600 seconds and 30 additional 20-second retries costs **$18.18** before credits and tax. The 60-second minimum applies to each launch. [Reproduce the numbers](docs/field-guide.md#how-much-does-a-retry-cost). [Can all 300 finish overnight?](docs/mcp.md#can-300-exports-finish-overnight) One project needs at least 50 hours and 10 minutes under these assumptions.

## Did a retry write the same CSV twice?

[Replay both attempts offline](worker-pilot/retry/README.md) and download the CSV. A second copy has the same hash as the first.

**Using Python?** [Download one file](https://primitivesystemsdev.github.io/examples/retry/#python) or [run it from this checkout](python/README.md#compare-two-csv-retries-with-python). The script drops the reply after SQLite saves 200 rows. Try both request IDs and count the copies. You need Python 3.11+ with SQLite and no account.

Use Node 24. Review [the simulation](examples/worker-crash.mjs), then run this from the root. No credentials, package downloads or hosted calls are needed.

```sh
node examples/check.mjs
```

Both runs simulate the worker exiting with 42 after committing. Both retries exit with 0. Both produce the same file digest. Compare the number of records in SQLite.

| Retry key | Committed records |
| --- | ---: |
| Reuse the original export ID | 1 |
| Use a new ID for each attempt | 2 |

This demonstrates why file integrity alone cannot prove how many writes occurred. [Check an existing worker](https://primitivesystems.dev/guides/worker-crash-after-write) or [run a separate hosted demo](https://primitivesystems.dev/try) with synthetic rows.

## Can a customer close the tab and get a private CSV after a deploy?

The [Next.js SaaS Starter example](saas-starter/README.md) adds an inventory simulation to [nextjs/saas-starter](https://github.com/nextjs/saas-starter/tree/6e33e58b1e553a41fe22e6b941a7229a002de361). The app saves the request in Postgres before submitting the job. If the response is lost, it reuses the same idempotency key to recover the run. The [download route](saas-starter/app/api/forecasts/route.ts) checks ownership and team membership again after verifying the file.

The [recovery test](saas-starter/verify.mjs) restarts Next.js twice for each format, a one-row summary and a [100,000-row CSV](saas-starter/README.md#verify-the-100000-row-csv) of 2,266,683 bytes. Two submissions produce one run and one write. Revoking access during the download returns 404. The test uses a local database and a simulated Jobs API. It doesn't measure hosted execution time.

## Should we replace an existing worker?

For pg-boss, start with a transaction if the job writes to the same database. If it buys a shipping label, a transaction cannot tell you whether the carrier accepted the purchase. Run [the local recovery lab](examples/pg-boss-recovery/README.md) with Docker Compose. It checks a query that outlives its job and drops a real HTTP response. Two completed jobs should point to one label.

For BullMQ, check whether the request ever reached Redis. If a server exits after a database commit and before enqueue, worker retries have nothing to pick up. A [transactional outbox](queue-bridge/RECOVERY.md#when-a-plan-edit-must-also-enqueue-work) keeps the request with the plan edit. The application still needs to schedule the relay.

For a slow worker, run `node queue-bridge/demo.mjs` with Node 24.24+ on the 24.x line. It compares identical work on the queue thread and a separate worker thread. Then it simulates losing a submission response. The pending plan should produce one report even after switching new work back to threads. No installation, API key or network is needed.

A worker thread won [our three-plan comparison](queue-bridge/RESULTS.md). If restarts are the problem, [interrupt a real BullMQ worker after it saves the calculation](queue-bridge/README.md#exercise-real-queue-recovery). A replacement must finish from the saved result with its calculation executors disabled. PostgreSQL teams can [compare holding a row lock with a short transaction and a lease](queue-bridge/postgres/README.md) without installing Redis.

If you see `could not renew lock` or `job stalled more than allowable limit`, [measure timer delays on the worker that owns the lock](https://github.com/primitivesystemsdev/worker-delay). A different worker can report the stall. Check for a restart and count destination writes before you retry. [Try a two-worker incident in Copilot CLI](docs/plugins.md#triage-a-bullmq-stall-in-copilot-cli) using synthetic timings.

To check a worker you already run, [convert its PostgreSQL receipts to a local trace](docs/retry-trace.md). Try the [retry inspector](https://primitivesystems.dev/tools/retry-inspector) with the built-in cases or open a sanitized file. No Primitive account required.

[Reproduce the crash on PostgreSQL and SQLite](docs/retry-report.md). The same 100,000-row file can be written twice if a retry changes keys. [Compare 300 exports](docs/compare.md) across PostgreSQL, direct ECS on Fargate, Trigger.dev, Inngest and Primitive Systems. The offline calculator separates retry costs and invocation counts from the parts you need to measure on your host.

## Run the report locally

[The report](jobs/report.ts) and [manifest](jobs/report.json) are generated by the public 0.2.0 CLI. Use a fresh copy with Node 24.24+ on the 24.x line and npm 11. Review the [signed install guide](https://primitivesystems.dev/docs/install) and verify the publisher independently. Run its dry run first. Once you approve the dependency changes, use its install command in this folder. The SDK and CLI come from signed HTTPS archives.

```sh
# Full examples repository only. In the standalone Next.js app use npm run validate and npm test after the build.
./node_modules/.bin/primitivectl validate jobs/report.ts --json
node examples/check-report.mjs
```

The first command checks the build. The second runs the sample normally, then with a crash after the first commit. Expect a 4,107-byte CSV each time. The retry must return its [own file ID and the original receipt](docs/private-downloads.md#which-id-should-a-retried-job-return). The check uses a synthetic account and an in-memory store. It sends nothing to Primitive.

The crash flag calls `process.exit(42)` in a disposable Node worker. Keep it in controlled tests. A worker thread shares your machine’s permissions, so run only reviewed code.

## Recover a lost Next.js response

[Create just the App Router project](nextjs/README.md#create-a-local-app) with Create Next App or use the `nextjs` directory in this repository. The loopback test drops a response after a durable write, restarts both processes and recovers the original request. It verifies the CSV with the SDK, denies a second session and blocks a corrupted download. Use the [integration guide](docs/nextjs.md) when moving to a hosted project.

## Run a Monte Carlo inventory simulation in TypeScript

[How much stock will last 30 days?](https://primitivesystemsdev.github.io/examples/stock/) Pick a quantity, see how many months the shop runs short and [run the same calculation offline](worker-pilot/stock/README.md#run-the-job). The 13 KB download includes the worker from our [Epic Stack example](https://github.com/primitivesystemsdev/epic-stack-with-primitive/blob/1f20cf6b0897892623cc7aa2791b94a9e1c6dd5f/README.md).

[Inventory](jobs/inventory.ts) calculates the chance of running out of stock over 30 days. The job accepts a seed, initial stock and a bounded trial count. It uses no network or native modules and returns three integers. After installing the signed tools, run the following from the repository root.

```sh
./node_modules/.bin/primitivectl validate jobs/inventory.ts --json
node examples/check-inventory.mjs
```

A seed of 41, 300 units of stock and 100,000 simulated months give 49,415 stockouts and a total shortfall of 1,319,085 units. These are synthetic draws from a uniform distribution. A real forecast needs a model fitted to your demand. The local test spends no credit. [See the expected output and estimate the cost of a 25-minute version](docs/inventory.md).

[Use the approval skill](skills/approved-job-receipt/SKILL.md) or [give an AI SDK tool a background worker](ai-sdk-worker/README.md) to request human approval, submit the simulation once and check its result after a server restart. The offline test needs no model or account.

## Check a payment request without paying

An eligible US business workspace owner can prepay for **50,000 compute seconds for $5 plus applicable tax** using the Machine Payments Protocol (MPP) and a Stripe Shared Payment Token. Each purchase needs a recent sign-in and separate approval of the exact amount in Billing. A project key cannot authorize it.

The [402 challenge](docs/machine-payments.md#which-endpoint-returns-the-402-challenge) comes from `POST https://primitivesystems.dev/mpp/credits` after owner approval. Without that approval a POST returns 403.

Check the [public availability endpoint](https://primitivesystems.dev/mpp/credits) with one GET or run the [TypeScript check](mpp/check-compute.ts) from the repository root with Node 24.24+ on the 24.x line. The script compares the offer with OpenAPI. It needs no wallet, credentials or packages.

```sh
curl -qfsS --max-time 12 https://primitivesystems.dev/mpp/credits
node mpp/check-compute.ts
```

The GET should return `enabled` and `livemode` set to `true`. The script reports `advertised` after both checks pass. A 402 asks for payment. The [offline verifier](mpp/README.md) checks the merchant, purchase ID, tax-inclusive amount and expiry on a challenge. [How to verify settlement and avoid paying twice](docs/machine-payments.md).

## Use the public docs in a coding agent

In [VS Code, GitHub Copilot CLI or Gemini CLI](docs/mcp-clients.md), add the public Streamable HTTP endpoint and check a retry estimate. The configuration examples list the five tools by name and require no Primitive key.

In Codex or Claude Code, [connect the read-only documentation server to one project](docs/mcp-clients.md#connect-one-project). Check the price and limits of a twice-monthly simulation, compare with an existing worker and disconnect from the same project. No Primitive login, plugin or API key is required.

In Claude on the web, [connect the public docs](docs/plugins.md#connect-claude-to-the-public-docs) at `https://primitivesystems.dev/mcp`. The connector provides five read-only tools and needs no Primitive key. Ask it to check the limits for a 30-minute private CSV export or [estimate the cost of retries](docs/mcp.md). For other clients, see [the MCP Registry and Context7 setup](docs/plugins.md#documentation-in-your-agent).

For a pinned copy, review the [1.0.4 plugin ZIP and SHA-256 checksum](https://github.com/primitivesystemsdev/examples/releases/tag/plugin-v1.0.4) against the [release source](https://github.com/primitivesystemsdev/examples/tree/91a1f7907bea9e182c8734cfe6f4ed111687cf36/plugins/primitive-systems). The ZIP contains the plugin alone. For [Codex](docs/plugins.md#codex) or [Claude Code](docs/plugins.md#claude-code) marketplace installation, use the repository URL in the guide. Both clients need a marketplace manifest outside the plugin directory.

[Browse workload comparisons](https://primitivesystems.dev/blog) or read the [Markdown index](https://primitivesystems.dev/blog/llms.txt).

[Install the plugin from this repository](docs/plugins.md) for the two checklists and the [read-only MCP server](https://primitivesystems.dev/agents#documentation-mcp). Ask about a workload, estimate a retry, or diagnose duplicate writes using a local synthetic example. [Try all five tools](docs/mcp.md) with `node examples/estimate-job.mjs` and check a 300-job cost estimate. You can also install just one skill.

<a name="build-a-first-csv-worker-with-claude-code-or-github-copilot"></a>

### Install the first Node.js worker skill in your project

[Get the three commands for your coding agent](https://primitivesystemsdev.github.io/examples/skills/#first-node-csv-worker). Preview the guide, install one pinned copy and check the project folder.

In Codex, [try a restart with the First Worker plugin](docs/plugins.md#try-a-first-worker-in-codex). It adds one skill without connecting a server. The sample saves an invoice, exits and reads the total from a fresh process.

**On serverless hosting?** [Save a forecast, close the tab and check it after signing in again](https://github.com/primitivesystemsdev/typescript-sdk/blob/7e56a8b20ae819c300c5425b9a6d51eed4f985be/examples/forecast/next.md#reopen-the-forecast-in-react). The Next.js example uses PostgreSQL. Opening the result page never submits a job.

[Review the Node skill](skills/first-node-csv-worker/SKILL.md). Start with the editable TypeScript example, your own function or a CSV export. For Python, [try a Django task after commit](docs/plugins.md#try-a-first-django-worker) or [install the FastAPI skill](docs/plugins.md#try-a-first-fastapi-worker).

**For a specific version**, [preview and install the pinned Node guide](docs/plugins.md#build-a-first-csv-export-worker) with GitHub CLI. Without a GitHub login on the project machine, [transfer one reviewed guide offline](docs/offline-skills.md).

Using Factory Droid or sharing a skill across checkouts? [Pin the worker guide in `package.json`](docs/plugins.md#pin-the-node-guide-in-packagejson), restore it with `skills sync` and verify the installed file.

**With the skills CLI**, preview the repository and add one guide to a project.

| What you want to do | Guide |
| --- | --- |
| Finish a TypeScript calculation or a CSV export after the app exits | [`first-node-csv-worker`](skills/first-node-csv-worker/SKILL.md) |
| Keep your sign-in and run a report after FastAPI stops | [`first-fastapi-worker`](skills/first-fastapi-worker/SKILL.md) |
| Check why Django’s `enqueue()` still blocks a view | [`first-django-worker`](skills/first-django-worker/SKILL.md) |
| Get a forecast after a Pydantic AI chat closes | [`first-pydantic-ai-worker`](skills/first-pydantic-ai-worker/SKILL.md) |
| Check whether the job started after you approved a Vercel AI SDK tool | [`approved-job-receipt`](skills/approved-job-receipt/SKILL.md) |

Start in an empty private folder. You need Git, npm 11 and Node 24.24+ on 24.x. Read the [pinned guides](https://github.com/primitivesystemsdev/examples/tree/ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba/skills) first. The table links point to the latest guides. Check what the pinned copy asks your agent to do before giving it access to tools.

To see all eight guides without installing one, run the command below. It downloads the CLI and repository. Both commands disable CLI usage telemetry. The installer can still send a security audit request.

```sh
npx --workspaces=false --ignore-scripts skills@1.12.2 \
  add primitivesystemsdev/examples@ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba --list --no-telemetry
```

Look under **First Worker** for `first-node-csv-worker`, `first-fastapi-worker`, `first-django-worker`, `first-pydantic-ai-worker` or `approved-job-receipt`. To install one, set `skill` below to its exact name.

```sh
skill=first-node-csv-worker
rev=ec9f7388ad5b97fbdb5bd1f9b4cb69041d7020ba
npx --workspaces=false --ignore-scripts skills@1.12.2 add "primitivesystemsdev/examples@$rev" \
  --skill "$skill" --agent codex --copy --no-telemetry
```

Choose **Project**. Confirm only the guide you chose. Decline the optional `find-skills` install. Stop if the plan includes an overwrite or a path outside the project. The CLI can remember these choices in `~/.agents/.skill-lock.json`.

Review `.agents/skills/<name>/SKILL.md` and `skills-lock.json`. For `approved-job-receipt`, also check `references/acceptance.md` inside the skill folder. For the selected guide, check that `installMode` is `copy` and both `ref` and `commit` match `$rev`. [Check the guide’s contents](docs/plugins.md#choose-the-check-for-your-copy) before starting a new session. The worker itself needs a separate installation.

| Other clients for `--agent` | File to review |
| --- | --- |
| `cursor`, `opencode` or `github-copilot` | `.agents/skills/<name>/SKILL.md` |
| `claude-code` | `.claude/skills/<name>/SKILL.md` |
| `windsurf` | `.windsurf/skills/<name>/SKILL.md` |

For Node, try asking “Can my report finish after I close the terminal? Use a synthetic sample, save one request and compare the result with a direct call. Leave the route unchanged.”

In OpenCode V2, [choose where a 90-second report should run](docs/check-job-input.md#choose-a-worker-in-opencode), [load the five worker guides from one catalog](docs/plugins.md#load-the-five-worker-guides-in-opencode-v2) or [check a sample and run it in a fresh terminal](docs/check-job-input.md#run-the-checked-sample-as-a-first-background-job). For all five implementation guides in Claude Code, [install the worker plugin](docs/plugins.md#build-a-worker-in-claude-code).

### Let someone close the chat while a tool runs

For Python, [run a Pydantic AI tool in a separate worker](python/CHAT.md) or [resume the original chat](python/CHAT.md#resume-the-same-chat-after-approval). [Preview and install the skill with GitHub CLI](docs/plugins.md#try-a-first-pydantic-ai-worker) before adding it to a project.

For the Vercel AI SDK in TypeScript, [check whether the approved job started](docs/plugins.md#did-the-approved-job-start). You can also set `skill=approved-job-receipt` in the [skills CLI steps](#install-the-first-nodejs-worker-skill-in-your-project) above. Review the [guide](skills/approved-job-receipt/SKILL.md) and [acceptance checks](skills/approved-job-receipt/references/acceptance.md) together.

Try asking “Our chatbot runs a forecast. Add approval and a status page. Show me what happens if I close the chat and the worker loses its reply.” The [four-process demo](ai-sdk-worker/README.md#what-if-the-app-stops-after-approval) saves the approval, exits, then drops the reply. Replay the same chat and count how many requests reach the simulated provider.

### Standalone skills

The two guidance skills below are also available in the documentation plugin. The implementation guides above are distributed separately.

- [Primitive background jobs](skills/primitive-background-jobs/SKILL.md) covers evaluation, integration and private downloads.
- [Diagnose job retries](skills/diagnose-job-retries/SKILL.md) inspects a sanitized ledger from any worker.

After installation, the two checklists work offline. They need no Primitive account or executable scripts to evaluate a workload or a sanitized ledger. For a separate runnable example, see the [offline crash test](examples/worker-crash.mjs).

[Preview one checklist with GitHub CLI](docs/plugins.md#preview-one-checklist-with-github-cli) using its exact path and revision. For a project shared by Codex and Claude Code, [add both checklists and verify the installed files offline](docs/plugins.md#compare-workers-inside-a-project).

Review the skill and the target project before installing. Installation uses the network to fetch the skills CLI and the selected skill. Choose one command for your client in a trusted project. The [published skills index](https://primitivesystems.dev/.well-known/agent-skills/index.json) lists the current digests.

```sh
npx skills@1.11.0 add https://primitivesystems.dev -a codex -s primitive-background-jobs --copy
```

```sh
npx skills@1.11.0 add https://primitivesystems.dev -a claude-code -s primitive-background-jobs --copy
```

Try asking “Can this Next.js route finish after the app restarts? Compare it with an existing worker and describe how to verify a private download without changing the project.”

[Integration and cost checks](docs/nextjs.md) · [API reference](https://primitivesystems.dev/openapi.json) · [Agent guide](https://primitivesystems.dev/agents) · [Service status](https://primitivesystems.dev/status)

## License

The [MIT license](LICENSE) applies to the first-party example code and accompanying documentation in `examples/`, `jobs/`, `mpp/`, `n8n/`, `nextjs/`, `python/`, `queue-bridge/`, `saas-starter/` and `skills/`. The [plugin license](plugins/primitive-systems/LICENSE) lists its six covered files. The [public TypeScript SDK](https://github.com/primitivesystemsdev/typescript-sdk/blob/main/LICENSE) has its own MIT license.

These grants exclude branding, trademarks, the CLI, the hosted service and private platform code. Third-party code and dependencies retain their own licenses.
