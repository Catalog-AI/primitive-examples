---
name: first-node-csv-worker
description: Add a first Node.js background worker. Try serverless TypeScript approval and status routes or a local CSV export. Return HTTP 202, recover a lost reply or test a function in VS Code.
---

# Run a Node.js calculation or CSV export after a restart

**Already sent?** Never resubmit to check. Keep the folder, queue, ID and exact input.
- [CLI invoice](#confirm-a-missed-invoice-reply), [invoice POST](#recover-a-lost-http-reply) or [`report-worker/` POST](#recover-or-change-the-function)
- [Function CLI](#did-the-request-save), or a forecast from its original `forecast-worker/`
- Function’s generated `route.mjs`, [GET only](#check-a-job-or-a-lost-http-reply)
- `editor-demo`, [confirm in VS Code](#run-a-first-typescript-worker-in-vs-code)
- CSV, run `node worker.mjs status ID` in the original `first-export/`. Stop unless ID and month match.
- Express November export, GET only in Bruno. Keep the export folder and check the current port.
- Agent forecast chat, [check the saved job](https://github.com/primitivesystemsdev/examples/blob/a9f74891b678b3fef2d5238c74130ab7887b603f/examples/agent-job/editor/README.md) in the original demo folder. Don’t repeat setup.
- Hosted, get permission to read status. A missing receipt stays unresolved.
- Container replacement, [check saved jobs](#check-for-saved-jobs-first) first

**Starting fresh?**
- Nuxt 4 on one persistent disk, [save a CSV from a server handler](https://github.com/primitivesystemsdev/examples/blob/5a14157aa8a60c5d115cb29691ea2cd6b1a05e2e/examples/first-worker-package/nuxt/README.md) and finish it after Nuxt stops. Keep app authorization and schedule a separate worker.
- VS Code without npm, [run a local job](#run-a-first-typescript-worker-in-vs-code)
- Own function and private persistent disk, [create a worker](#use-an-existing-typescript-or-javascript-function) and finish a synthetic request before adding a [route](#return-202-from-your-own-server)
- Serverless, [approve a job](#approve-a-forecast-and-check-it-later) or [compare locally](#forecast-stock-for-a-serverless-app)
- No function, try a [CSV retry](#try-a-csv-retry-before-changing-the-project) before creating [an invoice worker](#start-with-an-editable-typescript-example)

Reuse existing workers. Keep quick work inline and fix slow queries first. Use private disk and synthetic input. Get permission for downloads, writes and execution. Stop on errors. Never overwrite files.

Bash or Zsh. Node 24.24+ on 24.x or 26.15.1+ on 26.x. Use npm 11 for `npx`. Patch Node before opening old queues. Use patched Node 24 for 0.6.x. CLI upgrades leave old workers unchanged.

## Try a CSV retry before changing the project

For a fresh trial, [review the CLI and worker](https://github.com/primitivesystemsdev/examples/tree/1d1fb6fd23f0f93c1a188e724cdc2ba904f9549c/examples) and ask before downloading and running them. The worker saves a synthetic CSV, stops before acknowledging it, then retries. It uses temporary SQLite files and leaves no project. npm can cache the package.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.29.0 --json
```

Or run `node examples/first-worker.mjs --json` from the reviewed checkout. Require exit 0, `schemaVersion: 1`, `csvsEqual: true` and two cases with exits `[42, 0]`. Both produce the same 100,000 rows. Reusing the ID leaves one record, changing it leaves two. Stop on mismatch.

## Decide how many jobs must overlap

Get permission to download the CLI and replay six reports.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.26.0 --size 60000 4 --demo
```

Expect `"firstOnTimeSlots":3`. With a 60s deadline, two slots take up to 62s and three take 45s. More slots won’t fix `lateEvenWithoutWaiting`. [Replay your timings](https://github.com/primitivesystemsdev/examples/blob/main/docs/how-many-background-workers.md#use-your-own-timings), then load-test with room for variance. Keep one worker per SQLite queue. For more concurrency, use a queue with exclusive claims.

## Approve a forecast and check it later

For bounded calculations without network access, [try two routes](https://github.com/primitivesystemsdev/typescript-sdk/blob/7e56a8b20ae819c300c5425b9a6d51eed4f985be/examples/forecast/routes.md#run-it-offline). Run `sh examples/check-routes.sh` in a reviewed SDK checkout on macOS or Linux, Node 24.24+ on 24.x. Two approvals start one simulated job. Its 360-second reservation includes startup for both attempts. Use auth and durable storage. Ask separately for reads, deployment and paid runs.

## Forecast stock for a serverless app

Run every block from one private local folder. Record `pwd -P`. Stop if `forecast-worker/` exists. Serverless disk can lose this queue.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.26.0 --init --forecast &&
cat forecast-worker/forecast.ts forecast-worker/sample.json forecast-worker/package.json forecast-worker/first-job/job.json
```

Review the files first. Get permission to save a request and execute `forecast.ts`.

```sh
node forecast-worker/first-job/worker.mjs request demo-1 < forecast-worker/sample.json &&
node forecast-worker/first-job/worker.mjs work-next --id demo-1 &&
node forecast-worker/first-job/worker.mjs result demo-1
```

Expect `{"trials":10000,"stockouts":623,"totalShortfall":9774}` for this synthetic sample. Lost the reply? [Confirm](#did-the-request-save) from **inside** the original `forecast-worker/`.

### Compare a staged copy offline

With approval, stage locally. This runs the original worker’s read-only `confirm`. Stop if `forecast-worker/review/` exists. No upload.

```sh
(cd ./forecast-worker &&
  npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.26.0 --stage-job demo-1 measure review < sample.json) &&
cat forecast-worker/review/jobs/*
```

Review all three files. Get permission to compare from the parent with your privileges and a 30s limit.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.26.0 --compare-job forecast-worker/review < forecast-worker/sample.json
```

Require `{"mode":"local","matchesSavedResult":true,"job":"measure"}`. Keep `review/` private and out of Git, with a fresh name per comparison. For your own job, run beside `first-job/` with the completed ID and exact saved bytes. For `first-job-v2/`, [select that queue](#recover-or-change-the-function).
- Use the default worker and one pure named export in a self-contained `.ts` or `.mts` file. [Check it first](#use-an-existing-typescript-or-javascript-function). For a top-level list, [compare the invoice](#compare-the-invoice-offline).
- Objects need 1–16 required fields. Names use up to 40 ASCII letters, digits or underscores and start with a letter. Scalars are booleans, strings of 1–100 UTF-16 code units or numbers from −1 billion to 1 billion.
- Lists and array fields hold 1–1,000 numbers or flat records with the same 1–16 fields and types.
- Staged results must fit in 64 KiB of UTF-8 JSON. Local workers allow 256 KiB each way. A whole hosted request, including `input` and any `items` wrapper, must fit in 256 KiB.

A match covers one sample. Tighten and test the parser and schema. [Estimate the hold](https://github.com/primitivesystemsdev/examples/blob/main/examples/first-worker-package/README.md#take-a-finished-calculation-to-a-serverless-app). Estimates expire and set no cap. Get separate deployment and spending approvals. Submit once. If already sent, check that run. A new key can incur another charge.

## Run a first TypeScript worker in VS Code

**Already saved or unsure?** Reopen the original `invoice-worker/` folder and go straight to step 3. From a terminal in that folder you can run `node first-job/worker.mjs confirm editor-demo --input-file sample.json` with the same file.

For a new example on macOS or Linux, put Node on VS Code’s `PATH` and check `gh extension list`. If First Worker is missing, [review the extension](https://github.com/primitivesystemsdev/gh-first-worker/tree/v1.2.0) and get permission to download and install it.

```sh
gh extension install primitivesystemsdev/gh-first-worker --pin v1.2.0
```

Skip if installed at v1.2.0 (`e8d89355`). Ask before changing versions or writing files. Run once in a new, empty private folder.

```sh
gh first-worker invoice --vscode
```

Open `invoice-worker/` itself. Review `report.mts`, `first-job/job.json`, `sample.json` and the five `primitive-` tasks. Run each by hand with **Tasks: Run Task**. Don't start `serve` or automate tasks. Use `editor-demo`, never `demo-1`.
1. `primitive-preview` runs the function without saving. Get permission to run code and expect `{"count":3,"total":250}`.
2. `primitive-save` queues the exact bytes of `sample.json`. Get separate permission to save, run it once and expect `pending`. You can now close VS Code and reopen this folder.
3. `primitive-confirm` only reads. Require `editor-demo` and `pending` before pickup. On `succeeded`, skip to step 5. Stop on error or `conflict` (exit 0).
4. `primitive-run-saved` runs that job without a time limit. With permission to run code and no other active pickup, expect `succeeded`.
5. `primitive-read-saved` should print `{"count":3,"total":250}` for the original invoice.

Lost a reply? Run `primitive-confirm` in the original folder with `sample.json` unchanged, including its final newline. Never save to check. Another folder can queue a second job.

## Start with an editable TypeScript example

Use a new private folder without `invoice-worker/`. Already sent? Use the recovery list at the top.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.26.0 --init --example &&
pwd -P
```

Stop on setup failure. Keep the ID and printed parent path. Run each block from that path. In `invoice-worker/`, review `report.mts`, `first-job/job.json` and `sample.json` (50, 75, 125 cents). [Test HTTP](#return-http-202) or keep the worker stopped for this CLI trial. Check input and get permission to run code.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.26.0 --check-input < invoice-worker/sample.json
```

```sh
node invoice-worker/first-job/worker.mjs check-module &&
node invoice-worker/first-job/worker.mjs preview < invoice-worker/sample.json
```

Require `ok: true`, `loaded` and `{"count":3,"total":250}`. With permission to save, run this once.

```sh
node invoice-worker/first-job/worker.mjs request demo-1 < invoice-worker/sample.json
```

Expect `{"id":"demo-1","status":"pending"}`, then close the terminal.

### Confirm a missed invoice reply

Match `pwd -P` to the saved parent path and check the original disk or volume. Stop if unsure, since queues can share an ID and bytes. Use the saved ID and exact bytes, including whitespace. Run this alone (0.11.0+).

```sh
node invoice-worker/first-job/worker.mjs confirm demo-1 < invoice-worker/sample.json
```

Stop on error, missing or wrong ID, or `conflict` (exit 0). Never resubmit or regenerate. Continue only if `invoice-worker/first-job/README.md` shows `work-checked` (0.20.0+). Otherwise follow the original guide.
- `succeeded` — Run only the last line.
- `pending` — With approval and no active pickup, run once. For a [20-minute deadline](#did-the-request-save), add `--timeout-ms 1200000` before the first `<` (0.21.0+, macOS or Linux). Stop if unsupported.

```sh
node invoice-worker/first-job/worker.mjs work-checked demo-1 < invoice-worker/sample.json &&
node invoice-worker/first-job/worker.mjs result-checked demo-1 < invoice-worker/sample.json
```

Both lines recheck bytes and job definition. After timeout, failure or lost reply, confirm again. Expect `{"count":3,"total":250}`.

### Compare the invoice offline

After `demo-1` succeeds, keep the worker, queue and `sample.json` unchanged, including its newline. Don't repeat setup or save. From the saved parent path, stop if `invoice-worker/review/` exists. Get permission to download the CLI and write that folder. Staging only runs read-only `confirm`. It uploads nothing.

```sh
(cd ./invoice-worker &&
  npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.26.0 --stage-job demo-1 measure review < sample.json) &&
cat invoice-worker/review/jobs/*
```

Stop on any error. Read all three files. `calculation.ts` must match your reviewed `report.mts`. `measure.json` must accept only an `items` array of 1–1,000 numbers. `measure.ts` must check it and pass `input.items` to your function. In `invoice-worker/review/comparison.json`, require `"inputEnvelope":"items"` and an `inputSha256` matching `sample.json` as saved. Then get permission to run the staged code with your privileges and a 30s limit.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.26.0 --compare-job invoice-worker/review < invoice-worker/sample.json
```

Require `{"mode":"local","matchesSavedResult":true,"job":"measure"}`. On error, stop and keep the files. Keep `invoice-worker/review/` private and out of Git.

### Return HTTP 202

Review `invoice-worker/` including `route.mjs`, `route.test.mjs`, imports and `first-job/job.json`. With permission, test from its parent before editing. Expect two passes, exit 0, no server.

```sh
node --test invoice-worker/route.test.mjs
```

See `invoice-worker/route.md`. Import `handleInvoiceRequest` from `./invoice-worker/route.mjs`. Supply the unread Web Request and a stable unique owner string from server auth. Register confirm. Authenticate and rate-limit both POSTs and GET.

1. With approval, `POST /invoices` as `application/json` with `{"id":"november","cents":[50,75,125]}`. Require `202` and `/invoices/november` in both `Location` and `statusUrl`.
2. With approval for all pending work, run `node invoice-worker/first-job/worker.mjs serve` from the parent in another terminal on the same host (macOS/Linux). Don't use `november` as a CLI ID.
3. Only after a confirmed save, send `GET /invoices/november` as that owner. Expect `202` while pending, then `200` with `result` equal to `{"count":3,"total":250}`. Stop with Ctrl-C.

### Recover a lost HTTP reply

Lost reply or `503 save_unknown`? Keep the original mount. On 0.12.0+, send `POST /invoices/requests/confirm` with the original JSON as that owner. It only reads.
- Require `200` with `pending` or `succeeded`. Match `Location` and `statusUrl` to the expected path, e.g. `/invoices/november`, before a GET as that owner. For `pending`, use a running `serve` or start one only with approval for all pending work.
- `409 id_conflict` on either POST means different amounts, order or job definition. Stop. Don't poll or retry.
- `503 status_unknown` can mean a missing job, another owner or a failed read. Recheck later. Never poll on an unconfirmed save.

Older handlers may return `404` even for saved work. Keep old URLs on their original files and queue. Retry `POST /invoices` only with approval, identical owner, ID and ordered amounts. It may start a job.

## Use an existing TypeScript or JavaScript function

Use a pure named ESM export. Node needs explicit import extensions. It ignores `tsconfig` aliases. Async is fine. Keep JSON under 256 KiB each way.

Check `pwd -P` inside the package. If `first-job/` exists, skip setup. Keep its files, dependencies and queue. Inspect `job.json`. Never copy in a handler. For another job, [use a new label](#recover-or-change-the-function). Prepare a small synthetic `sample.json` with a known answer. Substitute your path and export below, using forward slashes. In CommonJS use `.mts` for ESM.

**Have the [GitHub CLI extension](#run-a-first-typescript-worker-in-vs-code) v1.2.0?** Check one isolated `.ts` or `.mts` entry. For `.mjs` use the local setup below. This links it without running code, resolving imports or writing files.

```sh
gh first-worker check './src/report.mts#buildReport'
```

Stop on error. After a pass, get permission to write files and pin it with `gh first-worker init './src/report.mts#buildReport'`. Then skip the npm setup and run [`check-module` and `preview`](#check-the-input-and-preview-the-result) before saving.

**Considering hosted execution?** With permission to download the CLI, check your standalone `.ts` or `.mts` entry before setup. Local workers can skip this.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.26.0 --check-entry './src/report.mts#buildReport'
```

This links the export without running it, loading dependencies or opening a queue. Omit the path only for a saved entry. On error, stop. Use a local worker for runtime imports, or isolate the calculation and check again. A pass rules out static runtime imports and re-exports. Check callability, dynamic imports, `require()`, file paths and side effects yourself.

Local `--from` also supports `.mjs` and imports Node can load. With permission to download the CLI and write files, create the worker once from the package folder. Leave its server handler unmounted.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.26.0 --init --from './src/report.mts#buildReport'
```

## Check the input and preview the result

Check the path, export and SHA-256 in `first-job/job.json`. Only the entry is pinned. Keep dependencies stable and SQLite private. Require `ok: true` and validate fields separately.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.26.0 --check-input < sample.json
```

Get permission to run reviewed code and imports with your privileges. Avoid secrets, network and side effects. Logs may leak data. Preview has no timeout or receipt. On 0.15.0+, require exit 0 and `{"status":"loaded"}` before saving.

```sh
node first-job/worker.mjs check-module
```

This imports the entry without calling the function or opening SQLite. Later imports may still fail. Before 0.15.0, use the [manual import check](https://github.com/primitivesystemsdev/examples/blob/main/examples/first-job.md#check-the-module-before-saving-a-request) with the path and export in `job.json`. Expect exit 0 without `loaded`. If an alias fails, finish pending work before switching to relative paths with extensions. Recheck helpers. Entry changes need a [new worker](#recover-or-change-the-function).

```sh
node first-job/worker.mjs preview < sample.json
```

Stop if this differs from your known answer. Keep the output to check the saved result.

## Finish after the caller exits

Skip this trial for existing jobs, unknown receipts, workers or HTTP flows. Use the recovery list at the top. Never submit through both CLI and HTTP. Use one synthetic input that is safe to recalculate. Keep exact bytes and a stable non-sensitive ID matching `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`. After the module check and preview match, get permission to save and run this once.

```sh
node first-job/worker.mjs request demo-1 < sample.json
```

After `pending` or a lost reply, open a new terminal in the same folder and confirm below. Never repeat the request.

### Did the request save?

Check the mount, since a copied queue can match. Use the original directory, ID and input, including whitespace. [Invoice paths differ](#confirm-a-missed-invoice-reply). Before 0.11.0, use the verified receipt. On 0.11.0+, run this alone.

```sh
node first-job/worker.mjs confirm demo-1 < sample.json
```

- Stop on error, missing or wrong ID, or `conflict` (exit 0). Never chain `confirm` with `&&`, resubmit or rerun setup.
- `succeeded` — Run only the last line for your version.
- `pending` — Check code and dependencies. If another pickup may be active, wait and confirm again. Otherwise run once with approval.

**0.20.0+** — Deadlines need macOS or Linux and `--timeout-ms` documented for `work-checked` in `first-job/README.md` (0.21.0+). Stop if unsupported. Omit the flag for unlimited pickup.

```sh
node first-job/worker.mjs work-checked demo-1 --timeout-ms 1200000 < sample.json &&
node first-job/worker.mjs result-checked demo-1 < sample.json
```

The 20 minutes include startup. Maximum one hour. Use a quiet, pure function without environment variables or subprocesses. After errors, timeout or lost reply, confirm again. A save can outlive the reply.

**0.11.0–0.19.x only** — Require a matching `confirm`. These steps ignore the file and have no deadline.

```sh
node first-job/worker.mjs work-next --id demo-1 &&
node first-job/worker.mjs result demo-1
```

Stop unless `demo-1` succeeded with the preview value. Next, add a [route](#return-202-from-your-own-server) or, before hosting, [compare a staged copy](#compare-a-staged-copy-offline).

### Count saved work when you return

On 0.9.0+ count the original queue without starting jobs.

```sh
node first-job/worker.mjs summary
```

For `demo-1` alone expect `{"pending":1,"completed":0}`, then `{"pending":0,"completed":1}`. Pending includes running and failed attempts. Counts don't identify IDs or active workers. A missing queue or error means unknown. On 0.8.1 or earlier keep all files and use `node first-job/worker.mjs status demo-1` with the saved ID.

### Check a saved result from Node.js

On 0.11.0+ read a matching result in the original project.

```sh
node --input-type=module <<'JS'
import { readFile } from "node:fs/promises";
import { readJobStatusChecked, readJobResult } from "./first-job/client.mjs";

const status = await readJobStatusChecked("demo-1", await readFile("sample.json"));
if (!status.ok) throw Error(status.outcome);
if (status.receipt.status !== "succeeded") throw Error("Still pending");
const result = await readJobResult(status.receipt);
if (!result.ok) throw Error(result.outcome);
console.log(JSON.stringify({ receipt: status.receipt, value: result.value }));
JS
```

Require the same receipt and value. Fix arguments on `not_started`. Stop on `conflict` or `unknown`. Check the queue for a missing ID or failed read.

### Keep a worker running across app restarts

On macOS or Linux run one worker per private queue. Use a quiet function without subprocesses or environment variables. The loop takes all pending work. Never pick up manually alongside it. For HTTP, get approval for all pending jobs and skip the CLI request. For a synthetic trial require `{"ids":[],"more":false}` from `node first-job/worker.mjs pending`. With permission, open another terminal.

```sh
node first-job/worker.mjs serve --timeout-ms 120000
```

For the synthetic trial, wait for `Ready` and submit here in a second terminal. Close it only on success.

```sh
node first-job/worker.mjs request demo-2 < sample.json
```

Polling can take 10 seconds. After `Completed 1.`, reopen here. Verify the ID too.

```sh
node first-job/worker.mjs status demo-2 &&
node first-job/worker.mjs result demo-2
```

Require `succeeded` and the matching value. Ctrl-C should print `Stopped after 1 completed.` Ctrl-C and SIGTERM stop new pickups. Current calls keep their deadline, including startup (2 minutes here, 30 seconds by default). For longer jobs, raise `--timeout-ms` up to one hour.

### Recover or change the function

Errors, timeouts and unexpected output exit 1, but saves can survive. Check pending IDs and receipts. Stop the loop before picking up one reviewed ID. Prefer `work-checked` with exact bytes. Fix the cause before restarting.

Agree on dispatch and access before server edits. After a lost `report-worker/` reply, keep its queue and `POST /reports/:id/confirm` with the original bytes as that owner. Stop unless 200. Then GET `/reports/:id/result` as the same owner. Expect 202 pending or 200 with result.

Finish pending jobs with the original entry and dependencies. From 0.4.0, entry changes block new IDs. Use a fresh label, e.g. `--init --from ./report.mts#buildReport --name v2` in `invoice-worker/`. For separate storage append `--separate-state` and use a new volume. Inspect `first-job-v2/job.json`, [check the module](#check-the-input-and-preview-the-result) and use that folder throughout. Keep the original queue for its IDs. Reusing them elsewhere starts new work.

**Comparing `first-job-v2/` before hosting?** Two queues can hold the same ID and input with different answers. Without `--name v2`, staging reads `first-job/` and can match the old answer. Use CLI 0.30.0 for both steps below. Start in the folder containing `first-job-v2/`, after its request succeeds. Replace `demo-1` with that ID and `sample.json` with the exact saved input. Keep the input, entry and both queues unchanged, with any separate volume mounted. Stop if `review-v2/` exists. Get permission to download the CLI and write that folder. Staging checks the saved receipt with `confirm` and uploads nothing.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.30.0 --stage-job demo-1 measure review-v2 --name v2 < sample.json &&
cat review-v2/jobs/*
```

Require `Staged jobs/measure.ts locally from first-job-v2/.` in the output. On an error or another queue name, stop and keep all files. Never drop `--name v2` to get past an error. Use an unused folder name for another attempt. Read all three files and check that `calculation.ts` matches the entry in `first-job-v2/job.json`. Then get separate permission to run the staged code with your privileges and a 30s limit.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.30.0 --compare-job review-v2 < sample.json
```

Require `{"mode":"local","matchesSavedResult":true,"job":"measure"}`. This step reads the staged files, so it takes no `--name`. Stop on any error. Keep `review-v2/` private and out of Git. Any upload needs separate approval.

## Return 202 from your own server

Require server authorization and skip CLI submission. If a request might be saved, [use GET](#check-a-job-or-a-lost-http-reply). Never resend `demo-1` over HTTP. Use one host with private persistent disk. Serverless storage can vanish after 202. In containers start fresh with `--separate-state` and [verify the volume](#create-and-verify-a-new-queue). Keep pre-0.22.0 queues, which lack this handler. Save as `job-route.mjs` or `.mts` beside `first-job/`. It denies all requests until connected.

```js
import { createJobHandler } from "./first-job/route.mjs";
export const handleJob = createJobHandler({
  // Check the session, owner and revision. For "save", also check approval and CSRF.
  // Return the stored { key, input }, or null to refuse. This stub refuses everyone.
  lookup: async (request, action) => null,
  // Check the value and return only the fields readers may see. Throw to refuse.
  selectResult: async (value) => { throw new Error("Not connected"); },
});
```

- Per approved revision, store owner, validated JSON bytes and a globally unique key such as `randomUUID()`. Reuse them on repeat approval. Changes need fresh approval and key.
- In `lookup`, return stored bytes as `Uint8Array`. Never trust the caller’s ID, key or bytes. Check the same authenticated owner on every call, including the final `"read"` before disclosure. Leave data and body untouched. See `first-job/route.d.mts`.
- Pass the full Fetch Request for POST and GET to `handleJob` and return its Response. Convert Node requests including headers and body. `req.user` won’t transfer. Set deadlines and rate limits. Keep `first-job/` outside bundles.
- Run the worker separately. With approval for all pending work use [serve with a deadline](#keep-a-worker-running-across-app-restarts) above your measured runtime.

### Check a job or a lost HTTP reply

Save with one empty POST. After a lost reply or POST 503, GET the same revision as that owner. GET never saves or runs work. Never POST to check. A POST body gives 400, unsupported methods 405.
- `202 pending` — Saved. A worker may be offline. Repeat GET only until your deadline.
- `200 succeeded` — Check only authorized fields appear in `result`.
- `404 not_found` — Access denied. This reveals no job status. Revocation leaves saved work intact.
- `409 conflict` — Input or job changed. Stop. Never substitute a new key.
- `503 unknown` — Missing job, failed callback or changed approval are possible. On GET, stop and [check the original key and bytes](#check-a-saved-result-from-nodejs) on the original disk.

### Try a request before wiring up the app

With permission, [try the forecast](https://github.com/primitivesystemsdev/examples/blob/a31e532dd430c9e6b9b672ef0161ad21f4f010a0/examples/first-worker-package/README.md#return-202-for-your-own-function) in a new folder. Save once, reopen and read (202). After checked pickup, require 200 with 623 stockouts in 10,000 trials. Use a synthetic account only. In your UI, change accounts mid-request and check that no previous result appears. Refresh must only read.

## Keep the queue when a container is replaced

SQLite normally sits beside the code. Container removal can lose it. Get permission for Docker, downloads and Compose changes. Never delete volumes or run `docker compose down -v`. Rendered config can expose secrets.

### Check for saved jobs first

If jobs exist or you’re unsure, keep the container. Check `first-job/job.json` and run `summary` there. For 0.8.1 or earlier use `pending` and `status` with saved IDs.
- **Default queue** (no `state`). Pause submissions, drain and read results in place. Keep container, mount, files and worker for old IDs. Never copy SQLite, edit `job.json` or mount over `first-job/` to convert.
- **Separate queue** (`"state": "separate"`). Use the table. Skip setup and preparation.
- **No saved jobs**. Create a new queue. Never replay old IDs there.

### Create and verify a new queue

Use `--separate-state` with a new function or invoice worker (CLI 0.10.0+). The CSV starter uses its own database.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.26.0 --init --example --separate-state &&
(cd ./invoice-worker && pwd -P)
```

Build the invoice from its printed folder. For your function use `--init --from ./src/report.ts#buildReport --separate-state`. For a second worker insert `--name v2` before the last flag. Use `first-job-v2` throughout and a fresh volume. [Check imports](#check-the-input-and-preview-the-result) inside the worker container before saving.

1. Review the code and `job.json`. Exclude `**/*.sqlite*` from image builds.
2. Mount one private local volume at `first-job/state/` in both containers on one host. Give both write access there and read access to the code. Other workers and environments need their own volumes.
3. In both containers, check that `/proc/self/mountinfo` lists the absolute `state` path as a mount point. Confirm both use the same volume. A changed Compose project name can select an empty one. The worker can't detect a missing mount.
4. Run `node first-job/worker.mjs summary` in the worker container.

| Output | Action |
| --- | --- |
| Counts, and `status` finds a known ID | Saved queue. Never prepare it. |
| Counts, but a known ID or expected work is missing | Likely the wrong volume. Stop and restore the original. |
| `No prepared queue in state/` | New, wrong or missing volume. Prepare only if step 3 passed and no jobs were ever saved. Otherwise restore the original. |
| `belongs to another job definition` or `Queue name changed` | Wrong volume, code or worker name. Restore the originals. |
| `The entry file changed` from `work-next` | Restore the reviewed code. `summary` can still pass. |
| Any other error | Stop. Do not prepare or delete files. |

For the verified new queue only, run this once by hand, never in image builds, startup scripts or restarts.

```sh
node first-job/worker.mjs prepare-state
```

Require `{"status":"prepared"}`. If a queue file already exists, return to the table.

### Test one replacement

Use only the new 0.26.0 invoice queue with all workers stopped. With permission to save, run this in the app container and require `pending`.

```sh
node first-job/worker.mjs request demo-1 < sample.json
```

Have the developer replace only the worker container, keeping the same code, volume and project name. Skip preparation. Check the replacement.

```sh
node first-job/worker.mjs summary &&
node first-job/worker.mjs confirm demo-1 < sample.json
```

Continue only with pickup approval, one pending job and `{"id":"demo-1","status":"pending"}`. A conflict exits 0. If the receipt differs, stop and inspect the mount.

```sh
node first-job/worker.mjs work-checked demo-1 < sample.json &&
node first-job/worker.mjs result-checked demo-1 < sample.json
```

Require `succeeded` and `{"count":3,"total":250}`. On failure stop and use the table. Never prepare another queue for recovery.

## Create the worker only when requested

Review [the starter](https://github.com/primitivesystemsdev/examples/tree/f6091cc0523f41dd62e0afd3568bc727bd47fd4a/examples/first-export) first. With permission, use a private folder outside workspace patterns with no `first-export/`. Preserve partial folders.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.26.0 --init &&
cd ./first-export &&
node --test worker.test.mjs &&
node worker.mjs request november 2026-11 &&
node worker.mjs status november &&
node worker.mjs work november &&
node worker.mjs status november &&
node worker.mjs work november
```

Require `pending`, then `succeeded`. Repeated work must return the same digest, 100,000 rows and 2,377,880 bytes. Keep SQLite files and exports private.

Change `buildExport` in `first-export/worker.mjs`. Keep one entry per record after the header. Request a fresh ID, run `node worker.mjs work ID` from the starter and check rows and digest. An old ID returns its old file. Bind IDs to immutable input. Keep the conditional save. Test concurrent workers, lost replies and changed input. For web apps add durable dispatch and owner checks at submission, status and download. Handle side effects separately.

## Optional TypeScript comparison

For jobs outliving the host compare `jobs/csv-export.ts` on Node 24.24+ within 24.x. With permission, in the fresh starter run `npm install --workspaces=false --ignore-scripts --save-exact @primitivesystemsdev/sdk@0.2.2`, then `node --test verify-job.mjs`. It checks CSV streaming, manifest and cancellation offline. The hosted job receives only a month and can't access your database or external APIs. Live runs can cost credit. Get separate approval for deployment, credentials and spending.
