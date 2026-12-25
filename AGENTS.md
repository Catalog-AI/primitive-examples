# Working with the Primitive Systems examples

Start with the app you have. Quick work can stay in the request. Keep an existing worker that meets the deadline.

- For Node.js with the app and worker on the same durable local disk, offer the [editable invoice worker](README.md#run-your-first-background-job) or [queue a function you already have](docs/first-worker.md#move-a-typescript-function-out-of-the-request).
- With GitHub CLI, [review the pinned extension](https://github.com/primitivesystemsdev/gh-first-worker/blob/v1.0.0/README.md#install) before installing it with permission. For a new worker, `gh first-worker init './src/report.ts#buildReport'` creates `first-job/` for the selected entry. Use one setup method. Skip setup if the directory already exists.
- For a Node route on that machine, [mount a generated handler](docs/first-worker.md#return-202-from-a-node-route). Check the current user and approved revision on the server. If a POST response goes missing, send only GET for that revision. Keep the original directory and input.
- If a chat closed after a tool asked to save a job, check whether the app recorded the request before taking any action. Use the authenticated status tool with the original revision. For the sample forecast, see [TanStack AI](examples/tanstack-ai-forecast/README.md#check-a-save) or [the OpenAI Agents SDK](examples/openai-agents-forecast/README.md#check-the-original-job). For a downloaded forecast demo, [read the saved job in the original folder](examples/agent-job/editor/README.md). Skip the download and save steps.
- For a stateless serverless host with no function chosen, offer the stock forecast. The invoice example needs persistent disk and its array input is incompatible with `--stage-job`. Ask before downloading or creating files, then run this in an empty private folder outside the app.

  ```sh
  npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.23.0 --init --forecast &&
  cat forecast-worker/forecast.ts forecast-worker/sample.json forecast-worker/package.json forecast-worker/first-job/job.json
  ```

  Setup doesn't run the forecast. If it fails, stop. Show the files and skip setup when following [the next local steps](examples/first-worker-package/README.md#forecast-stock-for-a-serverless-app). Leave the app's source and existing queues unchanged. Confirm the actual function, inputs and owner checks before adapting the example.
- For a local Node.js trial without npm or a clone, [check the report ZIP](examples/own-function/quick-report.md) with permission to download and unpack it. If there is already a saved request, skip setup and use `confirm` from its original folder.
- For a first Node.js worker with no app or framework yet, [save one forecast and finish it from a second terminal](docs/worker-after-restart.md).
- For Python 3.11+ with SQLite, [run one forecast offline](docs/first-worker.md#try-a-python-worker) from this checkout or [create an editable project](python/first_worker/README.md#start-from-one-verified-wheel). For a [single Python batch without a server](python/first_worker/README.md#run-a-batch-without-http), verify the ZIP before extracting it into a new private folder. Review the code and input with the developer before approval. To recover a reply, keep the original folder and revision and read `python3 -EBS -m first_worker receipt` there. Never prepare a replacement to check a save.
- For Django 6.1.4 on one machine, [review the worker skill](skills/first-django-worker/SKILL.md) or [try a Django task after commit](python/django_invoice/README.md) with `cd python && python -B -m django_invoice.check`. It uses temporary data. Without a checkout, [verify the request example ZIP](https://github.com/primitivesystemsdev/examples/releases/tag/django-request-434a48f0) before extracting it. It includes the request test and billing example. Keep the existing task backends and ask before copying files into an app.
- For a first FastAPI app with several owners, [keep an existing invoice handler](python/first_worker/README.md#already-have-the-approved-invoices-on-your-server) or [add the authenticated report router](python/first_worker/README.md#add-a-worker-to-an-existing-fastapi-app). Replace its sample policy with the app's own owner and approval checks.
- If the app and worker run on one machine and share the same durable local disk, keep the queue local in SQLite. With `--separate-state`, [mount the same volume for both](examples/first-worker-package/README.md#keep-the-queue-on-a-docker-volume). Run `prepare-state` only for a new queue, never to recover a request.
- For Netlify, [time the calculation and simulate a lost reply](examples/netlify-forecast/README.md). Keep short work on the existing host. A status check must never start a run.
- On a temporary or serverless disk, a local queue can lose requests. For a self-contained TypeScript calculation, check the [hosted limits](docs/first-worker.md#choose-where-the-job-runs). For an existing TypeScript export, offer the [optional entry check](docs/first-worker.md#can-the-function-run-on-its-own) before setup. Review the source and get permission before running it. With permission, [compare a finished synthetic request locally](docs/first-worker.md#take-the-finished-calculation-to-a-serverless-app). Staging invokes the trusted worker. Review the staged source before running it. Get separate approval for deployment and for any paid run.

The `first-worker` CLI and the SQLite workers it generates run on your machine. The CLI deploys nothing. Ask before using `--run-free-sample`, which submits a hosted job.

A hosted job runs a separately deployed TypeScript bundle. Python stays in your app. In the hosted example, the Next.js app authenticates the user, reads the source data and stores the run ID with its owner. The job receives up to 256 KiB of non-sensitive JSON and writes a private result. Each attempt can run for up to an hour with pure JavaScript dependencies and no internet access. For polling an external database or running a native binary, use a different worker.

For machine-readable guidance, read the [AI Catalog](https://primitivesystems.dev/.well-known/ai-catalog.json). You can [verify the server card from the homepage](docs/mcp.md#discover-the-docs-endpoint) with three public requests, before connecting an MCP client.

For local commands in first-worker 0.23.0, use Node 24.24+ on 24.x or 26.15.1+ on 26.x. Finish work saved with 0.6.x on Node 24 before starting a separate queue on Node 26.

If the developer is deciding whether to host a finished calculation, [check one run against their budget](docs/first-worker.md#check-the-cost-before-uploading-a-job). Use the saved validation and dry-run output with the original stage. A passing check leaves deployment and spending decisions to the developer.

Ask before downloading or creating files. Review the function, its imports and their top-level code, then get permission before running `check-module`, `preview`, `work-checked`, `work-next` or `serve`. In the [invoice example](docs/first-worker.md#save-an-invoice-request), save the path printed by `pwd -P`. Run every later command from that folder with the full `./invoice-worker/...` paths and compare the saved result with the preview. For an API, [test a lost reply](docs/first-worker.md#recover-a-lost-http-reply) before changing the report.

For a lost `POST /invoices` reply, check that the original queue is mounted. A handler generated by 0.12.0 or later can check the save without creating a job. Send the original ID and amounts in order to `POST /invoices/requests/confirm` under the same authenticated owner. Require HTTP 200, `pending` or `succeeded` and the expected invoice path in both `Location` and `statusUrl` before fetching the result. Stop on 409, 503 or a missing route. A GET by ID alone cannot confirm the amounts.

For a function worker generated by 0.9.0 or later, `node first-job/worker.mjs summary` counts pending and completed jobs without listing IDs. Running or interrupted work can be pending. Verify the receipt for a specific request before reporting success. On older workers use `status ID`.

For a 504 during submission, [confirm the exact request before reading](examples/invoice-http/gateway-timeout.md). For calculations over 30 seconds, [check the original ID and set a longer worker limit](docs/first-worker.md#run-a-15-minute-calculation).

For a local function worker, stop if setup or submission fails. A status or result by ID can belong to an earlier input. Choose a fresh ID for different input. For manual pickup with 0.20.0 or later, use `work-checked` as shown below. With 0.3.0 through 0.19.x, run `work-next --id ID` only after a confirmed save. For [one long calculation](docs/first-worker.md#run-a-15-minute-calculation) on macOS or Linux, stop the loop and check the generated guide. A worker created with 0.21.0 or later accepts `node first-job/worker.mjs work-checked ID --timeout-ms 1200000 < sample.json` for 20 minutes including startup. Use the original ID and file. If an older worker lacks this option, keep its queue and follow its own guide. After a timeout, confirm the save before retrying. A completed write can outlive the reply.

After a lost CLI reply, don't resubmit to check. With a function or invoice worker generated by 0.11.0 or later, run this from the same app directory. Use the original queue, ID and identical JSON bytes, including whitespace.

```sh
node first-job/worker.mjs confirm ID < sample.json
```

It never submits a request. Continue only if the JSON `status` is `pending` or `succeeded`. Stop on `conflict`, which also exits 0, and on any failed command. From Node, use `readJobStatusChecked` and continue only on `ok: true`. [Handle each reply](docs/first-worker.md#did-my-request-save) before deciding what to do. Never submit to an empty or replacement queue to recover a request. Older workers have no `confirm`. Ask before repeating a request there because it can save a new job.

To finish the saved job with a worker generated by 0.20.0 or later, compare `pwd -P` with the original path first. Two queues can hold the same ID and bytes, and these commands can't tell you it's the wrong queue. Get permission to run the function and check that no other worker is running.

```sh
node first-job/worker.mjs work-checked ID < sample.json &&
node first-job/worker.mjs result-checked ID < sample.json
```

A finished job returns its saved result without running again. Stop on any error, including a missing request, different bytes, a changed job definition or an older worker without these commands. For the invoice example, use its [full paths](README.md#run-your-first-background-job).

To explain a crash after a write without installing a worker, [replay the two cases](https://primitivesystemsdev.github.io/examples/retry/). The page models the writes in memory.

For a Python retry test, review [the script](python/free_export.py) and use `python3 -ISB python/free_export.py --check-local` from this checkout with Python 3.11+ and SQLite. Expect one write for a repeated request ID and two for a changed ID. The [download](https://primitivesystemsdev.github.io/examples/retry/#python) runs the same check. Stop there unless the user asks to try a hosted job.

For a local retry check, run `node examples/first-worker.mjs --json` from this checkout. Without a checkout, [review the npm command](examples/first-worker-package/README.md) and use `npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.23.0 --json` if downloads are allowed. Both run locally with synthetic data. [The implementation skill](skills/first-node-csv-worker/SKILL.md) walks through creating a worker in a new directory. For a local HTTP handler, the [Hono example](examples/stock-report/README.md) checks access on both requests and distinguishes a new stock count from a retry. For form submissions, the [SvelteKit app](sveltekit/README.md) tests two tabs and two server restarts.

Using shadcn MCP? [Search GitHub directly](docs/shadcn.md#search-github-without-changing-the-project) for `background worker` with `registries: ["primitivesystemsdev/examples#5eb15900db0d14980766a952b66b09d19c23de8a"]`. Show the files and ask before installing or changing settings. For one app, [add the report handler and worker directly](examples/own-function/README.md#install-the-report-in-an-existing-app). For a new sample, follow [the handoff](docs/shadcn.md#try-the-report-in-three-processes). If a save reply is missing, run only `node report-worker/report-demo.mjs confirm` in the original project. For a CSV, [add the local CSV worker](docs/first-worker.md#add-a-local-worker-to-an-existing-app-with-shadcn). Run `node first-export/app.mjs status ID` from the app root. Calling `worker.mjs` there can open a second database.

Already have a TypeScript or JavaScript function? [Compare a local worker with a direct call](examples/own-function/README.md) using `node --test examples/own-function/worker.test.mjs`. For a pure function that takes and returns JSON, [create the worker in the app package](docs/first-worker.md#move-a-typescript-function-out-of-the-request). Starting in 0.15.0, review the entry and its imports, get permission and run `node first-job/worker.mjs check-module` before saving anything. It runs top-level code. Require exit 0 and `{"status":"loaded"}`. If an alias breaks, [fix the import before saving](docs/first-worker.md#what-if-the-app-loads-the-module-but-node-cant). The [Node skill](skills/first-node-csv-worker/SKILL.md#use-an-existing-typescript-or-javascript-function) walks through the same setup. For workers generated by version 0.3.0 or later, [call `requestJob` from the server](docs/first-worker.md#queue-it-from-your-server). Authorize the owner, keep SQLite private and save the queue, ID and original JSON bytes for retries. For a different function, [use a separate queue](docs/first-worker.md#run-an-edited-or-second-function).

Need a function worker to stay up while the app restarts? On macOS or Linux, a worker generated by version 0.5.0 or later can [run in the foreground](examples/first-job.md#keep-a-worker-running). Review the code and pending IDs first. With permission, run `node first-job/worker.mjs serve` from the app root in a separate terminal. Run one per queue. It picks up every waiting request. Avoid external effects because calculations can repeat. Use Ctrl-C or SIGTERM and wait for the current pickup to finish. Check status by ID and use `readJobResult` with a succeeded receipt. Older queues and the CSV starter keep their original commands.

Adding a first Next.js worker? [Try a CSV export with Node alone](docs/nextjs.md#try-a-first-worker-without-npm). The [standalone template](https://github.com/primitivesystemsdev/nextjs-background-jobs) includes a persistent queue, a local skill and optional MCP configuration. The [SDK source and package tests](https://github.com/primitivesystemsdev/typescript-sdk) run independently.

Already have a TypeScript server? [Validate one job locally](docs/validate-typescript.md) with a separately verified CLI and the public npm SDK. Check the parser, result and retry settings before signing in.

## Choose a check

Use Node 24.24 or later on the 24.x line. Run these commands from the repository root. They need no package installation, credentials or payment method.

| Question | Command | What counts as evidence |
| --- | --- | --- |
| Would a thread protect the queue event loop? | `node queue-bridge/demo.mjs` | Compare result equality and timer delay. The [lost-response example](queue-bridge/README.md) is simulated. See the separate Docker test for an interrupted worker. |
| Will a worker pick up a job if the client never retries? | `node --test examples/verify-pickup.test.mjs` | [Check the saved bytes before retrying](docs/first-worker.md#will-the-job-finish-if-the-customer-never-retries). One control shows how resending first can hide a lost request. |
| Can a second process resume the same export? | `node --test examples/first-export/worker.test.mjs` | Concurrent workers leave one result. [Create a local starter](docs/first-worker.md#keep-a-worker-you-can-edit) only when a new directory is wanted. |
| Did the retry write twice? | `node examples/check.mjs` | The offline SQLite test reports one write with a stable key and two with changed keys. The SHA-256 values match in both cases. |
| How many slots meet the deadline? | `node examples/first-worker.mjs --size 60000 4 --demo` | [Replay local timings](docs/how-many-background-workers.md) and [measure the actual split](worker-pilot/measure-exports.md). Keep one worker per local SQLite queue. |
| What would retries cost and can the batch finish overnight? | `node examples/estimate-job.mjs` | Compare the hold, usage and [minimum time in one project](docs/mcp.md#can-300-exports-finish-overnight). Verify concurrency with `fetch` on `/limits` before promising a deadline. |
| Can I inspect a card-funded compute offer? | `node mpp/check-compute.ts` | Two public GETs compare the [MPP offer](https://primitivesystems.dev/mpp/credits) with its [OpenAPI contract](https://primitivesystems.dev/openapi.json). An advertised offer establishes neither eligibility nor payment. |
| Can I test the hosted client offline? | `node --test examples/hosted-export.test.mjs` | The tests use simulated responses. For an explicitly authorized live trial, review the [separate free sample and cleanup](docs/hosted-export.md). |
| Will the CLI preserve my JSON values? | `node examples/check-job-input.mjs < input.json` | [Check the original UTF-8 bytes](docs/check-job-input.md) before parsing or running the job. No network or credentials. |
| Does the CSV contain the right rows? | `node examples/check-csv.mjs --demo` | Two exports share the expected count. Only one matches [the independent source](docs/csv-completeness.md). Keep receipts and CSVs private. |
| Do the feed prices match my catalog? | `node examples/price-audit.mjs --demo` | Expect three comparisons and one price difference. [Check your own files locally](docs/price-audit.md). Resolve every review item before reporting agreement. Keep raw inputs and CSVs private. |
| How do I resume a large report? | `node --test examples/price-batch.test.mjs` | [Plan the entire comparison locally](docs/price-batch.md). The synthetic test resumes seven parts after two lost replies. No key or live requests needed. |

Only `node examples/estimate-job.mjs` and `node mpp/check-compute.ts` in the table contact public endpoints. For a deadline estimate without a network request, use a saved copy of the [batch calculator](https://primitivesystems.dev/tools/job-deadline). The [five MCP tools](docs/mcp.md) accept public examples and estimates. Keep project keys, customer data and payment credentials out of their inputs. They have no access to private runs and cannot deploy or buy credit.

On **HTTP 429** during a free trial, stop further submissions and clean up any trial you created. Report hosted verification as incomplete. Use `node examples/check.mjs` for local write counts and `node --test examples/hosted-export.test.mjs` for simulated API responses. [What each check proves](docs/hosted-export.md#what-if-the-free-trial-returns-http-429).

## Implement and verify an export

- For a Node.js PDF export, [set up the local statement worker](examples/statement-pdf/README.md#return-the-pdf-after-the-app-exits) with permission to download packages and create files. The renderer needs an abort signal and returns bytes. Review the JSON wrapper and use `--from ./local.mts#renderStatement --name statements`. In `examples/statement-pdf`, expect `202` from `node visit.mjs request`. After it exits, run `node first-job-statements/worker.mjs work-next`, then `node visit.mjs download`. Expect `200` and compare the PDF digest with `node demo.mjs`. The worker receipt covers the encoded JSON.

- When the app needs completion updates, [test both webhook arrival orders](docs/completion-webhooks.md). The local relay simulator sends six concurrent copies. Expect one PostgreSQL receipt, no extra provider reads for history and a separate authorization check at download. Never use the signing secret in a client or prompt.

- If PostgreSQL saved an edit but BullMQ never received a job, [check the enqueue transaction and relay](queue-bridge/RECOVERY.md#when-a-plan-edit-must-also-enqueue-work). If Redis acknowledged the job, reconcile queue state and the saved report before trying again.

- If a report goes backwards after an edit, [test two Graphile Worker jobs with one key](examples/graphile-report/README.md). From the root, `./examples/graphile-report/run.sh` uses local Docker Compose and downloads dependencies on first build. Check for 11 successful tasks across seven cases and an empty queue. In the active race, expect 111 cents in `guarded` and 33 in `unchecked`.

- If a pg-boss handler writes to an external service, check the effect separately from job status. The [shipping label lab](examples/pg-boss-recovery/README.md) requires Docker Compose and downloads images and dependencies on first build. From the root, run `./examples/pg-boss-recovery/run.sh`. Check for one purchase, one lookup and zero late database writes.

- To compare retries on an existing queue, [build a trace from PostgreSQL receipts](docs/retry-trace.md). Check the CLI's `verification.verdict`. A duplicate can return exit code 0. Missing evidence can return 6. Keep raw destination data local.

- With the Next.js SaaS Starter, use the [Postgres integration test](saas-starter/README.md). It exercises signed sessions, a lost reply, two restarts and a mid-download revocation. Its Jobs service runs locally. The [20-minute workload comparison](docs/typescript-cloud-run-jobs.md) gives costs and disqualifying constraints.
- The [Next.js App Router example](nextjs/README.md#create-a-local-app) runs on its own with Create Next App. See [its local checks](nextjs/AGENTS.md). Keep the stable idempotency key and original input across retries. After a lost response, resubmit the same request to recover the run.
- In the local Express sample, use the [Bruno collection](examples/express-export/bruno/README.md) to check an existing November export on the current server port. It only sends GET. A 200 can still mean pending. If the status is unclear, preserve the original files and stop.
- For a lost HTTP 202 from an [Express CSV export](examples/express-export/README.md#lose-the-202-response), check the original key with GET before repeating the PUT. In `examples/express-export`, install with `npm ci --ignore-scripts` using npm 11. Run `node restart.mjs` for a stopped API or `npm test` for a dropped reply.
- A 202 means accepted. Wait for success, verify ownership on every download and check the file length and SHA-256 before serving it. Use the [write evidence](docs/retry-report.md) to check for duplicate effects.
- To save a calculation back to Postgres, [test the conditional update](docs/inventory.md#save-a-background-job-result-to-postgres). Keep credentials and queries in the app. Check the owner, source revision and saved run ID when the result arrives.
- To check whether FastAPI BackgroundTasks is enough, [try the Python worker skill](skills/first-fastapi-worker/SKILL.md). Compare the result of a direct call with a request completed after stopping the server. In the [FastAPI starter](https://github.com/primitivesystemsdev/fastapi-background-worker/blob/2aa8d445c257147364a481c7a9cef789ef5ee0c9/README.md#start-the-worker-before-the-request), one worker can wait for future approvals. Confirm who can use the queue before starting it. Even a single pickup can run a job for any owner.
- [Create a FastAPI project with uvx](python/first_worker/README.md#create-an-editable-project) or [try the CLI](python/first_worker/README.md#try-it-from-github-with-uv). Approve one local forecast, stop the API after HTTP 202 and run the worker. Restart FastAPI and GET the original `Location`. A 200 with `pending` still means the result is outstanding.
- For a [Python or FastAPI caller](python/README.md), run `python3 -B python/test_forecasts.py` offline with Python 3.11+ and SQLite. For hosted forecasts, Python calls the TypeScript job. Keep the same target, stock revision and request key on retry. Never automatically retry an unconfirmed POST or create a new revision to recover a reply.
- For the [inventory example](docs/inventory.md) and [report job](jobs/report.ts), check the [signed installation instructions](https://primitivesystems.dev/docs/install) before changing dependencies. The SDK and CLI use signed HTTPS archives. After installation, run `node examples/check-report.mjs` to verify that the retry returns [the current file ID and a separate receipt](docs/private-downloads.md#which-id-should-a-retried-job-return).
- For a cost or billing question, recheck [current pricing](https://primitivesystems.dev/pricing) and the [approval steps](docs/machine-payments.md). A project key cannot authorize a refill. A 402 requests payment. Confirm the receipt and credited balance before reporting success.

[Public guide index](https://primitivesystems.dev/llms.txt) · [VS Code, Copilot CLI and Gemini CLI](docs/mcp-clients.md) · [Claude, MCP and Context7](docs/plugins.md#documentation-in-your-agent) · [Agent skills and plugins](docs/plugins.md) · [Example revisions](feed.json)
