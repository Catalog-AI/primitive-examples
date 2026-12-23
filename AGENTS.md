# Working with the Primitive Systems examples

These examples move bounded TypeScript work out of a web request. The Next.js app authenticates the user, reads the source data and stores the run ID with its owner. The job receives up to 256 KiB of non-sensitive JSON and writes a private result. Each attempt can run for up to an hour with pure JavaScript dependencies and no internet access. For polling an external database or running a native binary, use a different worker.

For machine-readable guidance, read the [AI Catalog](https://primitivesystems.dev/.well-known/ai-catalog.json). You can [verify the server card from the homepage](docs/mcp.md#discover-the-docs-endpoint) with three public requests, before connecting an MCP client.

Choosing a worker for a new app? [Run the offline retry check and compare where the job can run](docs/first-worker.md). Run `node examples/first-worker.mjs --json` from this checkout. Without a checkout, [review the npm command](examples/first-worker-package/README.md) and use `npx --ignore-scripts --yes @primitivesystemsdev/first-worker@0.5.0 --json` if downloads are allowed. Both run locally with synthetic data. [The implementation skill](skills/first-node-csv-worker/SKILL.md) walks through creating a worker in a new directory. For an HTTP handler, the [Hono API](hono/README.md) saves an owner and request ID. For form submissions, the [SvelteKit app](sveltekit/README.md) tests two tabs and two server restarts.

Using shadcn? If the project already uses [the registry](docs/shadcn.md), search for `background worker` with shadcn MCP. Ask before changing project settings. For one app, [add the report handler and worker directly](examples/own-function/README.md#install-the-report-in-an-existing-app). Run `node report-worker/report-demo.mjs request`, then repeat with `work` and `download`. For a CSV, [add the local CSV worker](docs/first-worker.md#add-a-local-worker-to-an-existing-app-with-shadcn). Run `node first-export/app.mjs status ID` from the app root. Calling `worker.mjs` there can open a second database.

Already have a TypeScript or JavaScript function? [Compare a local worker with a direct call](examples/own-function/README.md) using `node --test examples/own-function/worker.test.mjs`. For a trusted, pure export, [check its imports](examples/first-job.md#check-the-module-before-saving-a-request) and [create a 0.5.0 function worker](skills/first-node-csv-worker/SKILL.md#use-an-existing-typescript-or-javascript-function). With a 0.3.0, 0.4.0 or 0.5.0 worker, [call `requestJob` from the server](docs/first-worker.md#queue-it-from-your-server). Authorize the owner, keep SQLite private and save the queue, ID and original JSON bytes for retries. For a different function, [use a separate queue](docs/first-worker.md#run-an-edited-or-second-function).

Need a function worker to stay up while the app restarts? On macOS or Linux, a 0.5.0 worker can [run in the foreground](examples/first-job.md#keep-a-worker-running). Review the code and pending IDs first. With permission, run `node first-job/worker.mjs serve` from the app root in a separate terminal. Run one per queue. It picks up every waiting request. Avoid external effects because calculations can repeat. Use Ctrl-C or SIGTERM and wait for the current pickup to finish. Check status by ID and use `readJobResult` with a succeeded receipt. Older queues and the CSV starter keep their original commands.

Adding a first Next.js worker? [Try a CSV export with Node alone](docs/nextjs.md#try-a-first-worker-without-npm). The [standalone template](https://github.com/primitivesystemsdev/nextjs-background-jobs) includes a persistent queue, a local skill and optional MCP configuration. The [SDK source and package tests](https://github.com/primitivesystemsdev/typescript-sdk) run independently.

Already have a TypeScript server? [Validate one job locally](docs/validate-typescript.md) with a separately verified CLI and the public npm SDK. Check the parser, result and retry settings before signing in.

## Choose a check

Use Node 24.20 or later on the 24.x line. Run these commands from the repository root. They need no package installation, credentials or payment method.

| Question | Command | What counts as evidence |
| --- | --- | --- |
| Would a thread protect the queue event loop? | `node queue-bridge/demo.mjs` | Compare result equality and timer delay. The [lost-response example](queue-bridge/README.md) is simulated. See the separate Docker test for an interrupted worker. |
| Will a worker pick up a job if the client never retries? | `node --test examples/verify-pickup.test.mjs` | [Check the saved bytes before retrying](docs/first-worker.md#will-the-job-finish-if-the-customer-never-retries). One control shows how resending first can hide a lost request. |
| Can a second process resume the same export? | `node --test examples/first-export/worker.test.mjs` | Concurrent workers leave one result. [Create a local starter](docs/first-worker.md#keep-a-worker-you-can-edit) only when a new directory is wanted. |
| Did the retry write twice? | `node examples/check.mjs` | The offline SQLite test reports one write with a stable key and two with changed keys. The SHA-256 values match in both cases. |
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

- When the app needs completion updates, [test both webhook arrival orders](docs/completion-webhooks.md). The local relay simulator sends six concurrent copies. Expect one PostgreSQL receipt, no extra provider reads for history and a separate authorization check at download. Never use the signing secret in a client or prompt.

- If PostgreSQL saved an edit but BullMQ never received a job, [check the enqueue transaction and relay](queue-bridge/RECOVERY.md#when-a-plan-edit-must-also-enqueue-work). If Redis acknowledged the job, reconcile queue state and the saved report before trying again.

- If a report goes backwards after an edit, [test two Graphile Worker jobs with one key](examples/graphile-report/README.md). From the root, `./examples/graphile-report/run.sh` uses local Docker Compose and downloads dependencies on first build. Check for 11 successful tasks across seven cases and an empty queue. In the active race, expect 111 cents in `guarded` and 33 in `unchecked`.

- If a pg-boss handler writes to an external service, check the effect separately from job status. The [shipping label lab](examples/pg-boss-recovery/README.md) requires Docker Compose and downloads images and dependencies on first build. From the root, run `./examples/pg-boss-recovery/run.sh`. Check for one purchase, one lookup and zero late database writes.

- To compare retries on an existing queue, [build a trace from PostgreSQL receipts](docs/retry-trace.md). Check the CLI's `verification.verdict`. A duplicate can return exit code 0. Missing evidence can return 6. Keep raw destination data local.

- With the Next.js SaaS Starter, use the [Postgres integration test](saas-starter/README.md). It exercises signed sessions, a lost reply, two restarts and a mid-download revocation. Its Jobs service runs locally. The [20-minute workload comparison](docs/typescript-cloud-run-jobs.md) gives costs and disqualifying constraints.
- The [Next.js App Router example](nextjs/README.md#create-a-local-app) runs on its own with Create Next App. See [its local checks](nextjs/AGENTS.md). Keep the stable idempotency key and original input across retries. After a lost response, resubmit the same request to recover the run.
- For a lost HTTP 202 from an [Express CSV export](examples/express-export/README.md#lose-the-202-response), check the original key with GET before repeating the PUT. In `examples/express-export`, install with `npm ci --ignore-scripts` using npm 11. Run `node restart.mjs` for a stopped API or `npm test` for a dropped reply.
- A 202 means accepted. Wait for success, verify ownership on every download and check the file length and SHA-256 before serving it. Use the [write evidence](docs/retry-report.md) to check for duplicate effects.
- To save a calculation back to Postgres, [test the conditional update](docs/inventory.md#save-a-background-job-result-to-postgres). Keep credentials and queries in the app. Check the owner, source revision and saved run ID when the result arrives.
- To check whether FastAPI BackgroundTasks is enough, [try the Python worker skill](skills/first-fastapi-worker/SKILL.md). Compare the result of a direct call with a request completed after stopping the server.
- [Create a FastAPI project with uvx](python/first_worker/README.md#create-an-editable-project) or [try the CLI](python/first_worker/README.md#try-it-from-github-with-uv). Approve one local forecast, stop the API after HTTP 202 and run the worker. Restart FastAPI and GET the original `Location`. A 200 with `pending` still means the result is outstanding.
- For a [Python or FastAPI caller](python/README.md), run `python3 -B python/test_forecasts.py` offline with Python 3.11+ and SQLite. For hosted forecasts, Python calls the TypeScript job. Keep the same target, stock revision and request key on retry. Never automatically retry an unconfirmed POST or create a new revision to recover a reply.
- For the [inventory example](docs/inventory.md) and [report job](jobs/report.ts), check the [signed installation instructions](https://primitivesystems.dev/docs/install) before changing dependencies. The SDK and CLI use signed HTTPS archives. After installation, run `node examples/check-report.mjs` to verify that the retry returns [the current file ID and a separate receipt](docs/private-downloads.md#which-id-should-a-retried-job-return).
- For a cost or billing question, recheck [current pricing](https://primitivesystems.dev/pricing) and the [approval steps](docs/machine-payments.md). A project key cannot authorize a refill. A 402 requests payment. Confirm the receipt and credited balance before reporting success.

[Public guide index](https://primitivesystems.dev/llms.txt) · [VS Code, Copilot CLI and Gemini CLI](docs/mcp-clients.md) · [Claude, MCP and Context7](docs/plugins.md#documentation-in-your-agent) · [Agent skills and plugins](docs/plugins.md) · [Example revisions](feed.json)
