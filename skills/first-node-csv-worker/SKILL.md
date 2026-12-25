---
name: first-node-csv-worker
description: Add a first Node.js background worker to a web app. Run a long TypeScript calculation or CSV export, return HTTP 202, check a saved job after a lost reply and compare a forecast locally before hosting.
---

# Run a Node.js calculation or CSV export after a restart

**Lost a reply?** Stop. Keep the queue, ID and exact input. Check the [CLI invoice](#confirm-a-missed-invoice-reply), [invoice POST](#recover-a-lost-http-reply), [function CLI](#did-the-request-save) or [report POST](#recover-or-change-the-function). For a function’s generated `route.mjs`, [use GET](#check-a-job-or-a-lost-http-reply).

**Have a function and private persistent disk?** [Create a worker](#use-an-existing-typescript-or-javascript-function), [preview](#check-the-input-and-preview-the-result) and [finish a synthetic request](#finish-after-the-caller-exits) before adding a [route](#return-202-from-your-own-server). On serverless, [compare locally](#forecast-stock-for-a-serverless-app).

CSV in progress? From the original `first-export/`, run `node worker.mjs status ID`. Stop unless ID and month match. For a forecast, [confirm](#did-the-request-save) in the original `forecast-worker/`.

For the Express November export, use GET only in Bruno. Keep the export folder and check the current port.

Lost the agent forecast chat? [Check the saved job](https://github.com/primitivesystemsdev/examples/blob/a9f74891b678b3fef2d5238c74130ab7887b603f/examples/agent-job/editor/README.md) in the original demo folder. Don’t repeat setup or save again.

Reuse existing workers. Keep quick work inline. Fix slow queries first. [Check saved jobs](#check-for-saved-jobs-first) before replacing containers. Use private disk and synthetic input. Get permission for downloads, writes and execution. Stop on errors. Never overwrite files.

Use Node 24.24+ (24.x) or 26.15.1+ (26.x), npm 11 and Bash or Zsh. Update Node before opening old queues. Use patched Node 24 for 0.6.x. No function? Try [invoices](#start-with-an-editable-typescript-example) or a [CSV retry](#try-a-csv-retry-before-changing-the-project).

## Decide how many jobs must overlap

Try the [browser demo](https://primitivesystemsdev.github.io/examples/) or get permission to download and replay six reports.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.25.0 --size 60000 4 --demo
```

Expect `"firstOnTimeSlots":3`. At one job per slot and a 60s deadline, two slots take up to 62s, three take 45s. Extra slots won’t fix `lateEvenWithoutWaiting`.

[Replay your timings](https://github.com/primitivesystemsdev/examples/blob/main/docs/how-many-background-workers.md#use-your-own-timings), then load-test. Leave room for variance.

Keep one worker per SQLite queue. For more concurrency, choose a queue with exclusive claims.

## Forecast stock for a serverless app

Return to the same private local folder for each block. Record `pwd -P`. Stop if `forecast-worker/` exists. No account needed. Serverless disk can lose this queue.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.25.0 --init --forecast &&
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
  npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.25.0 --stage-job demo-1 measure review < sample.json) &&
cat forecast-worker/review/jobs/*
```

Review all three files. Get permission to compare from the parent with your privileges and a 30s limit.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.25.0 --compare-job forecast-worker/review < forecast-worker/sample.json
```

Require `{"mode":"local","matchesSavedResult":true,"job":"measure"}`. Keep `review/` private and out of Git. Use a fresh name for each comparison.

For your own job, use the directory containing `first-job/`, completed ID and exact saved bytes. Check these limits.

- One pure named export in a self-contained `.ts` or `.mts` file. [Check it first](#use-an-existing-typescript-or-javascript-function). Use the default worker. For a top-level list, [compare the invoice](#compare-the-invoice-offline).
- For an object, supply 1–16 required fields. Start names with an ASCII letter and use at most 39 more ASCII letters, digits or underscores. Scalar values are booleans, strings of 1–100 UTF-16 code units or numbers from −1 billion to 1 billion.
- A list or array field holds 1–1,000 numbers or 1–1,000 flat records. Every record needs the same 1–16 fields and types, with no nested arrays or objects.
- Staging requires a saved result of at most 64 KiB of UTF-8 JSON. A local worker allows 256 KiB each way. For a hosted run, the whole request must fit in 256 KiB including `input` and, for a top-level list, `items`.

A match covers one sample. Tighten and test the parser and schema. [Estimate the hold](https://github.com/primitivesystemsdev/examples/blob/main/examples/first-worker-package/README.md#take-a-finished-calculation-to-a-serverless-app). Estimates expire and set no cap. Get separate deployment and spending approvals. Submit once. If already sent, check that run. A new key can incur another charge.

## Start with an editable TypeScript example

Use a new private folder without `invoice-worker/`. Already sent? [Confirm the CLI request](#confirm-a-missed-invoice-reply) or [check the POST](#recover-a-lost-http-reply).

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.25.0 --init --example &&
pwd -P
```

Stop on setup failure. Keep the ID and printed parent path. Run each block from that path.

In `invoice-worker/`, review `report.mts`, `first-job/job.json` and `sample.json` (50, 75, 125 cents). [Test HTTP](#return-http-202) or keep the worker stopped for this CLI trial. Check input and get permission to run code.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.25.0 --check-input < invoice-worker/sample.json
```

```sh
node invoice-worker/first-job/worker.mjs check-module &&
node invoice-worker/first-job/worker.mjs preview < invoice-worker/sample.json
```

Require `ok: true`, `loaded` and `{"count":3,"total":250}`. With permission to save, run this once.

```sh
node invoice-worker/first-job/worker.mjs request demo-1 < invoice-worker/sample.json
```

Expect `{"id":"demo-1","status":"pending"}`. Close the terminal when the command exits.

### Confirm a missed invoice reply

Compare `pwd -P` with the saved parent path. Check the original disk or volume. Stop if unsure. Different queues can share the same ID and bytes.

Use the saved ID and exact bytes, including whitespace. Run this check alone (0.11.0+).

```sh
node invoice-worker/first-job/worker.mjs confirm demo-1 < invoice-worker/sample.json
```

Stop on error, missing or wrong ID, or `conflict` (exit 0). Never resubmit or regenerate. Use the block only if `invoice-worker/first-job/README.md` shows `work-checked` (0.20.0+). Otherwise follow the original guide.

- `succeeded` — Run only the last line.
- `pending` — With approval and no active pickup, run once. For a [20-minute deadline](#did-the-request-save), add `--timeout-ms 1200000` before the first `<` (0.21.0+, macOS or Linux). Stop if unsupported.

```sh
node invoice-worker/first-job/worker.mjs work-checked demo-1 < invoice-worker/sample.json &&
node invoice-worker/first-job/worker.mjs result-checked demo-1 < invoice-worker/sample.json
```

Both lines recheck bytes and job definition. After timeout, failure or lost reply, confirm again. Expect `{"count":3,"total":250}` for the sample. Finish here or [compare it offline](#compare-the-invoice-offline).

### Compare the invoice offline

After `demo-1` succeeds, you can check the same answer in a standalone job. Use first-worker 0.25.0+ for lists. Keep the worker, queue and `sample.json` unchanged, including its newline. Don't run setup or save again.

From the saved parent path, stop if `invoice-worker/review/` exists. Get permission to download the CLI and write that folder. Staging runs the original worker’s read-only `confirm` for `demo-1` and uploads nothing.

```sh
(cd ./invoice-worker &&
  npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.25.0 --stage-job demo-1 measure review < sample.json) &&
cat invoice-worker/review/jobs/*
```

**Stop on any error. Read all three files.**
- `calculation.ts` matches your reviewed `report.mts`.
- `measure.json` requires an object with only `items`, an array of 1–1,000 numbers.
- `measure.ts` checks that object, then passes `input.items` to the original function.

In `invoice-worker/review/comparison.json`, require `"inputEnvelope":"items"`. Its `inputSha256` covers the original file bytes, so compare with `sample.json` as saved. Don't wrap the list yourself.

Ask before running the staged code locally with your permissions. The comparison stops at 30 seconds.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.25.0 --compare-job invoice-worker/review < invoice-worker/sample.json
```

Require `{"mode":"local","matchesSavedResult":true,"job":"measure"}`. On error, stop and keep the files. Keep `invoice-worker/review/` private and out of Git. No deployment is needed.

For your own calculation near or above 30 seconds, follow the [longer job guide](https://github.com/primitivesystemsdev/examples/blob/eb08b9cd873aad1aabd154093c0c7e42d296ec70/examples/first-worker-package/README.md#stage-a-job-that-takes-over-30-seconds) instead.

### Return HTTP 202

Review `invoice-worker/` including `route.mjs`, `route.test.mjs`, imports and `first-job/job.json`. With permission, test from its parent before editing. Expect two passes, exit 0, no server.

```sh
node --test invoice-worker/route.test.mjs
```

See `invoice-worker/route.md`. Import `handleInvoiceRequest` from `./invoice-worker/route.mjs`. Supply the unread Web Request and a stable unique owner string from server auth. Register confirm. Authenticate and rate-limit both POSTs and GET.

1. With approval, `POST /invoices` as `application/json` with `{"id":"november","cents":[50,75,125]}`. Require `202` and `/invoices/november` in both `Location` and `statusUrl`.
2. With approval for all pending work, run `node invoice-worker/first-job/worker.mjs serve` from the parent in another terminal on the same host (macOS/Linux). Don't use `november` as a CLI ID.
3. Only after a confirmed save, GET `statusUrl` as that owner. `GET /invoices/november` gives `202` while pending, then `200` with `result` equal to `{"count":3,"total":250}`. Stop with Ctrl-C.

### Recover a lost HTTP reply

Lost reply or `503 save_unknown`? Keep the original mount. On 0.12.0+, send `POST /invoices/requests/confirm` with the original JSON as that owner. It reads without running the job.

- Require `200` with `pending` or `succeeded`. Match `Location` and `statusUrl` to the expected path, e.g. `/invoices/november`, before a GET as that owner. For `pending`, leave the job to a running `serve`. If none is running, start one only with approval for all pending work.
- `409 id_conflict` on either POST means different amounts, order or job definition. Stop. Don't poll or retry.
- `503 status_unknown` can mean a missing job, another owner or a failed read. Recheck later. Never poll on an unconfirmed save.

Older handlers may return `404` even for saved work. Keep old URLs on their original files and queue. Retry `POST /invoices` only with approval, identical owner, ID and ordered amounts. It may start a job.

## Use an existing TypeScript or JavaScript function

Use a pure named ESM export. Node needs explicit import extensions. It ignores `tsconfig` aliases. Async is fine. Keep JSON under 256 KiB each way.

Check `pwd -P` inside the package. If `first-job/` exists, skip setup. Keep its files, dependencies and queue. Inspect `job.json`. Never copy in a handler. For [another job](#recover-or-change-the-function), add `--name v2` and use `first-job-v2/` throughout.

Prepare a small synthetic `sample.json` with a known answer. Substitute your path and export below. Use forward slashes. In CommonJS use `.mts` for ESM.

**Considering hosted execution?** With permission to download the CLI, check your standalone `.ts` or `.mts` entry before setup. Skip this check for a local worker.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.25.0 --check-entry './src/report.mts#buildReport'
```

The check links the export without running it, loading dependencies or opening a queue. Omit the path only for a saved entry.

- On error, stop. Keep runtime imports local or isolate the calculation and check again.
- A pass rules out static runtime imports and re-exports. Check callability, dynamic imports, `require()`, file paths and side effects yourself.

Local `--from` also supports `.mjs` and imports Node can load. With permission to download the CLI and write files, create the worker once from the package folder. Leave its server handler unmounted for now.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.25.0 --init --from './src/report.mts#buildReport'
```

Already using our GitHub CLI extension v1.0.0? With permission to write files, run `gh first-worker init './src/report.mts#buildReport'` instead. Use only one setup command.

## Check the input and preview the result

Check the path, export and SHA-256 in `first-job/job.json`. Only the entry is pinned. Keep dependencies stable and SQLite private. Require `ok: true` and validate fields separately.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.25.0 --check-input < sample.json
```

Get permission to run reviewed code, including imports. It runs with your privileges. Avoid secrets, network and side effects. Logs may leak data. Preview has no timeout or receipt.

For workers generated by 0.15.0 or later, require exit 0 and `{"status":"loaded"}` before saving.

```sh
node first-job/worker.mjs check-module
```

This imports the entry without calling the function or opening SQLite. Later imports may still fail.

Before 0.15.0, replace `check-module` with this [manual import check](https://github.com/primitivesystemsdev/examples/blob/main/examples/first-job.md#check-the-module-before-saving-a-request) using the path and export in `job.json`. Expect exit 0 without `loaded`.

Alias failed? Finish pending work before switching to relative paths with extensions. Recheck helpers. Entry changes need a [new worker](#recover-or-change-the-function). Inspect `first-job-v2/job.json` and use that folder throughout.

```sh
node first-job/worker.mjs preview < sample.json
```

Compare with your known answer. Stop if it differs. Keep the output to check the saved result. The [latency sample](https://github.com/primitivesystemsdev/examples/tree/eb08b9cd873aad1aabd154093c0c7e42d296ec70/examples/own-function) has 20 requests, `p95Ms` 260 and `overBudget` 2.

## Finish after the caller exits

Skip this trial for existing jobs, unknown receipts, workers or HTTP flows. Use [confirm](#did-the-request-save) for CLI work and the original route for HTTP ([generated GET](#check-a-job-or-a-lost-http-reply)). Never submit through both.

In the new worker, use one synthetic input that is safe to calculate again. Keep exact bytes and a stable non-sensitive ID matching `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`.

After the module check and preview match, get permission to save. Run this once.

```sh
node first-job/worker.mjs request demo-1 < sample.json
```

After `pending`, close the terminal. Open a new one in the same folder and confirm the same ID and file below. If the reply is missing, go straight to `confirm`. Never repeat the request.

### Did the request save?

Check the mount. A copied queue can match. Use the original directory, ID and input including whitespace. [Invoice paths differ](#confirm-a-missed-invoice-reply).

Before 0.11.0, use the verified receipt. A new CLI leaves old workers unchanged. On 0.11.0+, check separately.

```sh
node first-job/worker.mjs confirm demo-1 < sample.json
```

- Stop on error, missing or wrong ID, or `conflict` (exit 0). Never chain `confirm` with `&&`. Never resubmit or run setup again to check.
- `succeeded` — Run only the last line for your version.
- `pending` — Check code and dependencies. If another pickup may be active, wait and confirm again. Otherwise run once with approval.

**0.20.0+** — Omit `--timeout-ms 1200000` for unlimited pickup. Deadlines require macOS or Linux and support for `--timeout-ms` on `work-checked` in `first-job/README.md` (0.21.0+). A `serve` timeout alone won’t apply. Stop if unsupported.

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

Stop unless `demo-1` succeeded with the preview value. Then consider a [route](#return-202-from-your-own-server). Before deploying standalone TypeScript, [compare a staged copy](#compare-a-staged-copy-offline).

### Count saved work when you return

On 0.9.0+ count the original queue without starting jobs or listing IDs.

```sh
node first-job/worker.mjs summary
```

For `demo-1` alone expect `{"pending":1,"completed":0}`, then `{"pending":0,"completed":1}`. Pending includes running and failed attempts. Counts cannot identify a finished ID or active worker. A missing queue or error means unknown. On 0.8.1 or earlier keep all files and use `node first-job/worker.mjs status demo-1` with the saved ID.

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

Require the same receipt and value. The client checks size and digest. Fix arguments on `not_started`. Stop on `conflict` or `unknown`. Check the queue for a missing ID or failed read.

### Keep a worker running across app restarts

On macOS or Linux run one worker per private queue. Use a quiet function without subprocesses. Pickups have empty environments. The loop takes all pending work. Never pick up manually alongside it. For HTTP, get approval for all pending jobs and skip the CLI request. For a synthetic trial require `{"ids":[],"more":false}` from `node first-job/worker.mjs pending`. With permission, open another terminal.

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

Require `succeeded` and the matching value. Ctrl-C should print `Stopped after 1 completed.` Ctrl-C and SIGTERM stop new pickups. Current calls keep their deadline, including startup (2 minutes here, 30 seconds by default).

For longer jobs, [set the serve deadline](https://github.com/primitivesystemsdev/examples/blob/main/examples/first-worker-package/README.md#leave-the-worker-running) up to one hour. On 0.17.0+ [work-next by ID](https://github.com/primitivesystemsdev/examples/blob/main/examples/first-worker-package/README.md#run-one-approved-job-with-a-deadline) also takes a deadline. It ignores input files and defaults to unlimited.

### Recover or change the function

Errors, timeouts and unexpected output exit 1. Check pending IDs and receipts. Saves can survive. Stop the loop before picking up one reviewed ID. Prefer `work-checked` with exact bytes. Fix the cause before restarting.

Finish pending jobs with the original entry and dependencies. From 0.4.0, entry changes block new IDs. Use a fresh label, e.g. `--init --from ./report.mts#buildReport --name v2` in `invoice-worker/`. For separate storage append `--separate-state` and use a new volume. [Check the module](#check-the-input-and-preview-the-result) and use `first-job-v2/` throughout. Keep the original queue for its IDs. Reusing them elsewhere starts new work.

Report results and changes. Agree on dispatch and access before server edits. [New HTTP handler](#return-202-from-your-own-server) and [existing report routes](https://github.com/primitivesystemsdev/examples/blob/67de8b1c0a56bb33c1f7bd6b918539c9c0b3b2bb/examples/own-function/INSTALL.md) differ. For `report-worker/`, keep its queue. After a lost reply, `POST /reports/:id/confirm` with the original bytes as that owner. Stop unless 200. Then GET `/reports/:id/result` as the same owner. Expect 202 pending or 200 with result.

## Return 202 from your own server

For HTTP, require server authorization and skip CLI submission. If a request might be saved, [use GET](#check-a-job-or-a-lost-http-reply). Never resend `demo-1` over HTTP.

Use one host with private persistent disk. Serverless storage can vanish after 202. In containers start fresh with `--separate-state` and [verify the volume](#create-and-verify-a-new-queue). Keep pre-0.22.0 queues. They lack this handler.

Save as `job-route.mjs` or `.mts` beside `first-job/`. It denies all requests until connected.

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

Save with one empty POST. After a lost POST reply or POST 503, use GET the same revision as that owner. GET never saves or runs work. Never POST to check. A body on POST gives 400, unsupported methods 405.

- `202 pending` — Saved. A worker may be offline. Repeat GET only until your deadline.
- `200 succeeded` — Check only authorized fields appear in `result`.
- `404 not_found` — Access denied. This reveals no job status. Revocation leaves saved work intact.
- `409 conflict` — Input or job changed. Stop. Never substitute a new key.
- `503 unknown` — Missing job, failed callback or changed approval are possible. On GET, stop and [check the original key and bytes](#check-a-saved-result-from-nodejs) on the original disk.

### Try a request before wiring up the app

With permission, [try the forecast](https://github.com/primitivesystemsdev/examples/blob/a31e532dd430c9e6b9b672ef0161ad21f4f010a0/examples/first-worker-package/README.md#return-202-for-your-own-function) in a new folder. Save once, reopen and read (202). After checked pickup, require 200 with 623 stockouts in 10,000 trials. Synthetic account only.

In [Hono and React](https://github.com/primitivesystemsdev/examples/tree/451e33c8f28cf6185a53a934642c9b08487a3c53/examples/hono-forecast), change accounts mid-request. No previous result should appear. Refresh only offers a read.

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
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.25.0 --init --example --separate-state &&
(cd ./invoice-worker && pwd -P)
```

Build the invoice from its printed folder. For your function use `--init --from ./src/report.ts#buildReport --separate-state`. For a second worker insert `--name v2` before the last flag. Use `first-job-v2` throughout and a fresh volume. [Check imports](#check-the-input-and-preview-the-result) inside the worker container before saving.

1. Review the code and `job.json`. Exclude `**/*.sqlite*` from image builds.
2. Mount one private local volume at `first-job/state/` in both containers on one host. Give both write access there and read access to code outside the volume. Separate workers and environments need separate volumes.
3. In both containers, check that `/proc/self/mountinfo` lists the absolute `state` path as a mount point. Confirm both use the same actual volume. A changed Compose project name can select a new empty one. The worker cannot detect a missing mount if `state/` is an ordinary folder.
4. Run `node first-job/worker.mjs summary` in the worker container.

| Output | Action |
| --- | --- |
| Counts, and `status` finds a known ID | Saved queue. Never prepare it. |
| Counts, but a known ID or expected work is missing | Likely the wrong volume. Stop and restore the original. |
| `No prepared queue in state/` | New, wrong or missing volume. Prepare only if step 3 passed and no jobs were ever saved. Otherwise restore the original. |
| `belongs to another job definition` or `Queue name changed` | Wrong volume, code or worker name. Restore the originals. |
| `The entry file changed` from `work-next` | Restore the reviewed code. `summary` can still pass. |
| Any other error | Stop. Do not prepare or delete files. |

Only for the verified new queue, run this once by hand. Keep it out of image builds, startup scripts and restarts.

```sh
node first-job/worker.mjs prepare-state
```

Require `{"status":"prepared"}`. If a queue file already exists, return to the table.

### Test one replacement

Use only the new 0.25.0 invoice queue with all workers stopped. With permission to save, run this in the app container and require `pending`.

```sh
node first-job/worker.mjs request demo-1 < sample.json
```

Have the developer replace only the worker container, keeping the same code, volume and project name. Skip preparation. In the replacement, check the count and saved request.

```sh
node first-job/worker.mjs summary &&
node first-job/worker.mjs confirm demo-1 < sample.json
```

Continue only with pickup approval and `{"id":"demo-1","status":"pending"}`. A conflict exits 0. If the receipt differs, stop and inspect the mount.

```sh
node first-job/worker.mjs work-checked demo-1 < sample.json &&
node first-job/worker.mjs result-checked demo-1 < sample.json
```

Require one pending job, then `succeeded` and `{"count":3,"total":250}`. On failure stop and use the table. Never prepare another queue for recovery.

[Review the Compose example](https://github.com/primitivesystemsdev/examples/tree/main/examples/invoice-job/compose) before running it.

## Try a CSV retry before changing the project

Review [the CLI and worker](https://github.com/primitivesystemsdev/examples/tree/eb08b9cd873aad1aabd154093c0c7e42d296ec70/examples). With download approval use npm 11 and synthetic data.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.25.0 --json
```

Or in a reviewed checkout, set `cli="$PWD/examples/first-worker.mjs"` and run `node "$cli" --json`. Both use temporary SQLite and leave the project unchanged.

Require exit 0, `schemaVersion: 1`, `csvsEqual: true` and two cases with exits `[42, 0]` (crash after commit, then success). One ID saves one record. Changing ID saves two despite matching hashes. Stop on mismatch.

## Create the worker only when requested

Review `examples/first-export/` first. With permission, use a private folder outside workspace patterns with no `first-export/`. Preserve partial folders. For a checkout start with `node "$cli" --init &&`.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.25.0 --init &&
cd ./first-export &&
node --test worker.test.mjs &&
node worker.mjs request november 2026-11 &&
node worker.mjs status november &&
node worker.mjs work november &&
node worker.mjs status november &&
node worker.mjs work november
```

Check that `pending` becomes `succeeded`. The repeated work should return the same digest, 100,000 rows and 2,377,880 bytes. Keep SQLite files and exports private.

Change `buildExport` in `first-export/worker.mjs`. Keep one entry per record after the header. Request a fresh ID. From the starter, run `node worker.mjs work ID`. Check rows and digest. Replaying the same ID returns the previous file.

Bind IDs to immutable input. Keep the conditional save. Test concurrent workers, lost replies and changed input. For web apps add durable dispatch and owner checks at submission, status and download. Handle side effects separately.

## Optional TypeScript comparison

For jobs outliving the host compare `jobs/csv-export.ts` on Node 24.24+ (24.x). With permission, in the fresh starter run `npm install --workspaces=false --ignore-scripts --save-exact @primitivesystemsdev/sdk@0.2.2`, then `node --test verify-job.mjs`. It checks CSV streaming, manifest and cancellation offline.

The hosted job receives only a month and cannot access your database or external APIs. A live run can cost credit. Keep deployment, credentials and spending separate. Report local results, changed files and outstanding checks.
