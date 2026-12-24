---
name: first-node-csv-worker
description: Add a first Node.js background worker for a long-running TypeScript function, report or CSV export. Choose concurrency, test a local SQLite queue across restarts, return HTTP 202, recover a saved invoice, handle a lost reply or compare a stock forecast before hosting.
---

# Run a Node.js calculation or CSV export after a restart

**Saved an invoice or lost a reply?** Skip setup and submission. Keep the original queue, ID and exact input. For a CLI invoice with `sample.json`, [check the saved request](#confirm-a-missed-invoice-reply). Otherwise check the [invoice POST](#recover-a-lost-http-reply), [function CLI](#did-the-request-save) or [report POST](#recover-or-change-the-function).

Already sent a CSV request? Check its ID and month with `node worker.mjs status ID` in the original `first-export/` folder. Stop if missing or different. For a forecast, [confirm](#did-the-request-save) inside the original `forecast-worker/`.

Keep quick work inline. Fix slow queries first. Reuse an existing worker. Before changing a container, [check for saved jobs](#check-for-saved-jobs-first). Use private persistent disk and synthetic data. Get permission for downloads, writes and execution. Stop on errors. Never overwrite files.

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x with npm 11 and Bash or Zsh. Keep 0.6.x queues on patched Node 24. Update the runtime before opening old queues and preserve their files. Start with [your own function](#use-an-existing-typescript-or-javascript-function), [invoices](#start-with-an-editable-typescript-example), [serverless](#forecast-stock-for-a-serverless-app) or a [CSV retry](#try-a-csv-retry-before-changing-the-project).

## Decide how many jobs must overlap

The [browser demo](https://primitivesystemsdev.github.io/examples/) needs no install. With permission to download the package, run this synthetic replay.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.19.3 --size 60000 4 --demo
```

Each of six reports is due 60 seconds after arrival. A slot runs one job at a time. Expect `"firstOnTimeSlots":3`. Two slots take up to 62 seconds per report, three take 45. More slots cannot fix `lateEvenWithoutWaiting`.

[Replay your timings](https://github.com/primitivesystemsdev/examples/blob/main/docs/how-many-background-workers.md#use-your-own-timings), then load-test. In [ten CSV batches](https://github.com/primitivesystemsdev/examples/blob/f415f17306d16ba444454a58d2aa19ae55582b37/worker-pilot/measure-exports.md), replay left 1–12 ms to spare. Two workers with separate queues missed the deadline in eight batches.

Keep one worker per SQLite queue. For more concurrency, choose a queue with exclusive claims.

## Forecast stock for a serverless app

Use a private local folder without `forecast-worker/`. Record `pwd -P` and return there for each block. No account or deployment needed. An ephemeral serverless disk can lose this queue.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.19.3 --init --forecast &&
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

With approval, stage the finished job locally. This calls the trusted worker’s read-only `confirm` using the original files and queue. Stop if `forecast-worker/review/` exists. Nothing is uploaded.

```sh
(cd ./forecast-worker &&
  npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.19.3 --stage-job demo-1 measure review < sample.json) &&
cat forecast-worker/review/jobs/*
```

Review all three files. With approval, compare locally from the parent folder. The code runs with your permissions and a 30-second limit.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.19.3 --compare-job forecast-worker/review < forecast-worker/sample.json
```

Require `{"mode":"local","matchesSavedResult":true,"job":"measure"}`. Keep `review/` private and out of Git. Use a fresh name for each comparison.

To stage your own finished function, run from the directory containing `first-job/` with its completed ID and exact saved input. These limits apply.

- The source is a pure named export from one self-contained `.ts` or `.mts` file. [Check the entry](#use-an-existing-typescript-or-javascript-function) first. The invoice example takes a top-level array, so keep it local. Named workers such as `first-job-v2/` are unsupported.
- Use a JSON object with 1–16 required fields. Start names with an ASCII letter and use at most 39 more ASCII letters, digits or underscores. Scalar values are booleans, strings of 1–100 UTF-16 code units or numbers from −1 billion to 1 billion.
- An array field holds 1–1,000 numbers or 1–1,000 flat records. Every record needs the same 1–16 fields and types, with no nested arrays or objects.
- Staging requires a saved result of at most 64 KiB of UTF-8 JSON. A local worker allows 256 KiB each way. For a hosted run, the whole JSON request including the `input` wrapper must fit in 256 KiB.

A match covers one sample. Tighten and test the parser and schema. [Estimate the credit hold](https://github.com/primitivesystemsdev/examples/blob/main/examples/first-worker-package/README.md#take-a-finished-calculation-to-a-serverless-app). Estimates can go stale and set no cap. Get separate approval for deployment and paid execution. Submit once through one client. If the CLI or app already sent it, check that run and stop. A fresh key can incur another charge.

## Start with an editable TypeScript example

For a new trial, use a private folder without `invoice-worker/`. Already submitted? [Confirm the CLI request](#confirm-a-missed-invoice-reply) or [check the POST](#recover-a-lost-http-reply).

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.20.0 --init --example &&
pwd -P
```

Stop if setup fails. Record the printed parent path with the request ID. Run each block from that path.

Read `invoice-worker/report.mts`, `invoice-worker/first-job/job.json` and `invoice-worker/sample.json` (50, 75 and 125 cents). For a web app, [test the route](#return-http-202). For a CLI test, keep the worker stopped. Check the input, then get permission to load and run the code.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.20.0 --check-input < invoice-worker/sample.json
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

Replace `demo-1` throughout with the saved ID. Preserve the original file, including whitespace. Run this read-only check alone (0.11.0+).

```sh
node invoice-worker/first-job/worker.mjs confirm demo-1 < invoice-worker/sample.json
```

Read the JSON. Stop on `conflict` (exit 0), a different or missing ID, a missing file or any error. Never resubmit to check.

If `invoice-worker/first-job/README.md` documents `work-checked` (0.20.0+), use the checked commands below instead of ID-only pickup or result. Otherwise follow the original worker’s instructions. Never regenerate for recovery.

- `pending` — With approval and no other worker running, run both lines once.
- `succeeded` — Skip pickup. Run only the last line.

```sh
node invoice-worker/first-job/worker.mjs work-checked demo-1 < invoice-worker/sample.json &&
node invoice-worker/first-job/worker.mjs result-checked demo-1 < invoice-worker/sample.json
```

Both commands recheck the saved input and job definition. Stop on failure. After an interruption, confirm again. For the unchanged sample, expect `{"count":3,"total":250}` and finish here.

### Return HTTP 202

Inside `invoice-worker/`, review `route.mjs`, `route.test.mjs`, `first-job/job.json` and imports. Run the test from the original parent. With permission, test before editing. This uses a temporary queue without a server. Require two passes and exit 0.

```sh
node --test invoice-worker/route.test.mjs
```

See `invoice-worker/route.md`. From the parent, import `handleInvoiceRequest` from `./invoice-worker/route.mjs`. Pass the full unread Web Request and a stable unique owner string from server auth. Never accept a caller-supplied owner. Authenticate and rate-limit both POSTs and `GET /invoices/:id`. Register confirm explicitly.

1. With approval, `POST /invoices` as `application/json` with `{"id":"november","cents":[50,75,125]}`. Require `202` and `/invoices/november` in both `Location` and `statusUrl`.
2. With approval for all pending work, run `node invoice-worker/first-job/worker.mjs serve` from the parent in another terminal on the same host (macOS/Linux). Don't use `november` as a CLI ID.
3. Only after a confirmed save, GET `statusUrl` as that owner. `GET /invoices/november` gives `202` while pending, then `200` with `result` equal to `{"count":3,"total":250}`. Stop with Ctrl-C.

### Recover a lost HTTP reply

Lost the reply or got `503 save_unknown`? Don't rerun setup. Verify the original queue is mounted. For a handler generated by 0.12.0 or later, send `POST /invoices/requests/confirm` with the original JSON as the same owner. This read-only check runs no job and returns no total.

- Require `200` with `pending` or `succeeded`. Match `Location` and `statusUrl` to the expected path, e.g. `/invoices/november`, before a GET as that owner. For `pending`, leave the job to a running `serve`. If none is running, start one only with approval for all pending work.
- `409 id_conflict` on either POST means different amounts, order or job definition. Stop. Don't poll or retry.
- `503 status_unknown` can mean a missing job, another owner or a failed read. Recheck later. Never poll on an unconfirmed save.

Updating the CLI leaves older routes unchanged. Confirm can return `404` even for saved work. Keep old URLs on the original route, client, worker and queue. Retry an uncertain `POST /invoices` there only with approval and the same owner, ID and amounts in order. A repeat can create work.

## Use an existing TypeScript or JavaScript function

Use a pure named ESM export. Node needs explicit import extensions. It ignores `tsconfig` aliases. Async is fine. Keep JSON under 256 KiB each way.

Check `pwd -P` before each step. Use the package that owns the file. A workspace root might have a different one at the same path. If `first-job/` exists, inspect `job.json` and keep its files. [Use another name](#recover-or-change-the-function) for another job.

Prepare `sample.json` with a known answer. Substitute your path and export below. Use forward slashes. In CommonJS use `.mts` for ESM.

**Considering hosted execution?** With permission to download the CLI, check your standalone `.ts` or `.mts` entry before setup.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.19.3 --check-entry './src/report.mts#buildReport'
```

This links the export without evaluating the file, loading imports or opening a queue. Omit the path only to check a saved entry.

- On error, stop. Keep runtime imports local or isolate the calculation and check again.
- A pass rules out static runtime imports and re-exports. Check callability, dynamic imports, `require()`, file paths and side effects yourself.

For local work, `--from` also accepts `.mjs` and imports Node can load. Use the same path and export you checked.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.19.3 --init --from './src/report.mts#buildReport'
```

## Check the input and preview the result

In the app package, verify the path, export and SHA-256 in `first-job/job.json`. For [invoices](#start-with-an-editable-typescript-example), use the trial paths. Only the entry is pinned. Keep dependencies stable and SQLite private. This check runs no app code and saves nothing. Require `ok: true` and validate fields separately.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.19.3 --check-input < sample.json
```

Review the function, imports and top-level code. Get permission to run them. The module check, preview and pickup use normal permissions. Avoid secrets, network and outside effects. Logs and warnings can reveal data. Preview has no timeout or receipt.

Check imports in the worker environment. For workers generated before 0.15.0, skip `check-module`. Adapt the [manual import check](https://github.com/primitivesystemsdev/examples/blob/main/examples/first-job.md#check-the-module-before-saving-a-request) to the path and export in `job.json`. Expect exit 0 without a `loaded` message.

For workers generated by 0.15.0 or later, require exit 0 and `{"status":"loaded"}` before saving.

```sh
node first-job/worker.mjs check-module
```

This imports the pinned entry and checks the export without calling the function or opening the queue. Imports inside the function can still fail later.

For an unresolved alias, finish pending work with the originals. Import the relative file with its extension. For a changed helper, rerun the check. For a changed entry, create a [named worker](#recover-or-change-the-function) such as `--name v2` and keep the old one. Check `first-job-v2/job.json`. Substitute that folder in every command and import, starting with the module check.

```sh
node first-job/worker.mjs preview < sample.json
```

Compare with your known answer. The [latency sample](https://github.com/primitivesystemsdev/examples/tree/906ec27f104cf73f133337f0e75cd78fd3432a18/examples/own-function) has 20 requests, `p95Ms` 260 and `overBudget` 2.

## Finish after the caller exits

Continue only after the module check passes. Get permission to save. Keep the exact bytes and a stable non-sensitive ID matching `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`. Use a fresh queue.

```sh
node first-job/worker.mjs request demo-1 < sample.json
```

After `pending` for `demo-1`, close the terminal. Return to the same directory. If you missed the reply, keep the same ID and input file.

### Did the request save?

From the folder containing your original `first-job/` and `sample.json`, match the saved bytes, including whitespace, and the job definition. Substitute the original ID and input. This read-only check needs a worker generated by 0.11.0 or later. For invoices, [use the invoice paths](#confirm-a-missed-invoice-reply).

```sh
node first-job/worker.mjs confirm demo-1 < sample.json
```

Inspect the JSON. Never chain `confirm` to another command with `&&`. A conflict also exits 0.

- `pending` for the expected ID confirms the save. Check the original entry and dependencies separately. If `serve` or another pickup may be running, wait and confirm again later. Otherwise, with permission to run that ID, use the pickup below once.
- `succeeded` means the result is ready. Skip pickup and use `node first-job/worker.mjs result demo-1`.
- `conflict` means the bytes or job definition differ. Stop. Don't read the result. Use a new ID only for genuinely new work.
- If the command fails, nothing is confirmed. A missing ID or file also fails. Check the original files, queue and mount. Don't resubmit to find out. `request` can create an empty queue if the database is missing.

Older workers have no `confirm`. Installing a new CLI won't update them. An ID lookup with `status` can't establish which input was saved. Keep the original queue and use its verified receipt. Never create a replacement queue to recover a request.

```sh
node first-job/worker.mjs work-next --id demo-1 &&
node first-job/worker.mjs result demo-1
```

Require `succeeded` for `demo-1` and the preview value. For a standalone TypeScript job, [compare a staged copy](#compare-a-staged-copy-offline) before considering deployment.

### Count saved work when you return

From the original app directory, use a worker generated by 0.9.0 or later. This reads the whole queue without starting jobs or listing IDs.

```sh
node first-job/worker.mjs summary
```

With only `demo-1`, expect `{"pending":1,"completed":0}` after saving and `{"pending":0,"completed":1}` after pickup succeeds. A job stays pending during execution and after a failed attempt until a result is saved. Counts cannot tell you whether a worker is running or which request finished. If the queue is missing or the command fails, report the counts as unknown. For workers generated by 0.8.1 or earlier, keep the original files and queue. Use `node first-job/worker.mjs status demo-1` with the saved ID. Updating the CLI leaves existing workers unchanged.

### Check a saved result from Node.js

From the original project generated with 0.11.0 or later, read the matching completed request without saving it again.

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

Require the same receipt and value. The client checks size and digest. Fix arguments on `not_started`. Stop on `conflict` or `unknown`. A missing ID and an unreadable queue can both return `unknown`. Check the original queue before deciding how to proceed.

### Keep a worker running across app restarts

On macOS or Linux, use one worker per queue on the app’s private disk. Each pickup has an empty environment. Use a quiet function that starts no processes. Check `node first-job/worker.mjs pending`. Expect `{"ids":[],"more":false}`. With permission, start the loop in its own terminal. It runs all waiting requests in order. Avoid manual pickups until it stops.

```sh
node first-job/worker.mjs serve --timeout-ms 120000
```

At `Ready`, submit here in a second terminal. Close it only on success.

```sh
node first-job/worker.mjs request demo-2 < sample.json
```

Polling can take 10 seconds. After `Completed 1.`, reopen here. Verify the ID too.

```sh
node first-job/worker.mjs status demo-2 &&
node first-job/worker.mjs result demo-2
```

Check `succeeded` and the value. Press Ctrl-C and expect `Stopped after 1 completed.` Ctrl-C and SIGTERM stop new pickups. Active calls keep their deadline including startup (two minutes here, 30 seconds by default).

For longer jobs on macOS or Linux, [set `serve --timeout-ms`](https://github.com/primitivesystemsdev/examples/blob/main/examples/first-worker-package/README.md#leave-the-worker-running) above your measured time, up to an hour. Function workers generated by 0.17.0 or later [also accept it on `work-next --id ID`](https://github.com/primitivesystemsdev/examples/blob/main/examples/first-worker-package/README.md#run-one-approved-job-with-a-deadline), which otherwise has no limit.

### Recover or change the function

Errors, timeouts or unexpected output stop the loop with exit 1. Check status and pending IDs before restarting. A result may be saved. Work can repeat. To bypass a blocker, stop the loop and run `node first-job/worker.mjs work-next --id demo-1` for a reviewed ID. Fix the cause before resuming.

Finish pending work before edits. If you already edited, restore the exact earlier entry and dependencies to finish it. Workers since 0.4.0 reject new IDs on entry changes. Rerun the pinned CLI with an unused label, such as `--init --from ./report.mts#buildReport --name v2` in `invoice-worker/`. For a job on a separate volume, append `--separate-state` and give v2 its own new volume. Use `first-job-v2/` for commands and imports. Review it and pass its [module check](#check-the-input-and-preview-the-result) before saving. Keep `first-job/` and its queue for old IDs. IDs in other queues start new work.

Report results and changed files. Single-user setup leaves the caller unchanged. Before server edits, agree on dispatch and owner checks for submission, status and results. If your API runs on Node 24.24+ on 24.x and shares the worker’s private disk, see the [report handler with `POST /reports/:id/confirm`](https://github.com/primitivesystemsdev/examples/blob/67de8b1c0a56bb33c1f7bd6b918539c9c0b3b2bb/examples/own-function/INSTALL.md). The guide assumes its `report-worker/` files are installed. After a lost reply, POST the original bytes to that route as the same user. Only `200` confirms the save. Stop on `409` or `503`. Once confirmed, GET `/reports/:id/result` as that user. Expect `202` while pending and `200` with the result.

## Keep the queue when a container is replaced

By default, SQLite sits beside the generated code. Without a persistent mount, removing the container loses it. Give the developer these steps. Get explicit permission before running Docker, pulling images or editing Compose files. Never delete volumes or run `docker compose down -v`. Rendered Compose config can expose secrets.

### Check for saved jobs first

Ask whether the app has ever saved jobs. If yes or unsure, do not replace the container. Check `first-job/job.json` and run `summary` in the current container's app directory. For 0.8.1 or earlier, use `pending` and `status` with saved IDs.

- **Default queue** (no `state` in `job.json`). Keep its container or mount, files and worker. Pause submissions, finish pending IDs there and read the results. Keep it for old IDs. Never copy its SQLite files, edit `job.json` or mount over `first-job/` to convert it.
- **Separate queue** (`"state": "separate"`). Skip setup and preparation. Use the table below.
- **Confirmed no saved jobs**. Create a new queue. Never send an old ID to it. That starts new work.

### Create and verify a new queue

Use `--separate-state` with a new function or invoice worker (CLI 0.10.0+). The CSV starter uses its own database.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.20.0 --init --example --separate-state &&
(cd ./invoice-worker && pwd -P)
```

For the invoice, build from the printed directory. For your function, use `--init --from ./src/report.ts#buildReport --separate-state`. Only for a distinct new function beside an existing worker, put `--name v2` before the last flag. Use `first-job-v2` throughout and a new volume. With permission, pass the [module check](#check-the-input-and-preview-the-result) in the worker container before saving.

1. Review the code and `job.json`. Exclude `**/*.sqlite*` from image builds.
2. Mount one private local volume at `first-job/state/` in the app and worker containers on the same host. Both need write access there and read access to the code. Keep code outside the volume. Use a separate volume per worker and environment.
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

Use only the new 0.20.0 invoice queue with all workers stopped. With permission to save, run this in the app container and require `pending`.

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

Require one pending job first, then `succeeded` and `{"count":3,"total":250}`. If any command fails, stop and use the table. Never prepare a replacement queue to recover a job.

For an optional complete setup, review the [Compose guide](https://github.com/primitivesystemsdev/examples/tree/main/examples/invoice-job/compose) before running it.

## Try a CSV retry before changing the project

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x and synthetic data. Review the [CLI and worker](https://github.com/primitivesystemsdev/examples/tree/906ec27f104cf73f133337f0e75cd78fd3432a18/examples) first. With permission to download the pinned package using npm 11, run the local check.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.19.3 --json
```

For a reviewed checkout instead, set `cli="$PWD/examples/first-worker.mjs"` at its root and run `node "$cli" --json`. Both routes use temporary SQLite files and leave the project unchanged.

Require exit 0, `schemaVersion: 1`, `csvsEqual: true` and two cases. Both cases should show exits `[42, 0]` for a crash after commit and a successful retry. The same request ID saves one record. A changed ID saves two even though the CSV hashes match. Stop on an unexpected result.

## Create the worker only when requested

Review `examples/first-export/` in the source above. Use a private directory the developer chose where `first-export` does not exist and will not match a workspace pattern. Only run `--init` with permission to create the starter. Preserve any existing or partial directory. For the checkout route, replace the first line below with `node "$cli" --init &&`.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.19.3 --init &&
cd ./first-export &&
node --test worker.test.mjs &&
node worker.mjs request november 2026-11 &&
node worker.mjs status november &&
node worker.mjs work november &&
node worker.mjs status november &&
node worker.mjs work november
```

Check that `pending` becomes `succeeded`. The repeated work should return the same digest, 100,000 rows and 2,377,880 bytes. Keep SQLite files and exports private.

Change `buildExport` in `first-export/worker.mjs` for the requested report. Keep one entry per emitted record after the header so the saved count matches the file. Request a fresh ID after changing the calculation. Run `node worker.mjs work ID` with that ID from the starter directory. Check the row count and digest, then replay by ID. A saved ID returns its previous file.

Bind its stable ID to an immutable input snapshot. Keep the conditional save and test concurrent workers, lost replies and changed input under the same ID. The starter runs manually for one local user. A web app also needs durable dispatch and owner checks at submission, status and download. Protect separate effects like sending email independently.

## Optional TypeScript comparison

Use Node 24.24+ on 24.x for the SDK. If the calculation must outlive the host, compare `jobs/csv-export.ts` with the SQLite version. With permission to install dependencies in the fresh starter, run `npm install --workspaces=false --ignore-scripts --save-exact @primitivesystemsdev/sdk@0.2.2`, then `node --test verify-job.mjs`. This checks the streamed CSV, manifest and cancellation offline after installation.

The hosted job receives only the month. It cannot open the app database or call external APIs. Hosting requires separate setup and authorization and can consume credit. Report what ran locally, what files changed and what still needs verification. Keep deployment, credentials and paid runs out of the exercise.
