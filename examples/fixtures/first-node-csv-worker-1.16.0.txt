---
name: first-node-csv-worker
description: Add a first Node.js background worker for a long-running TypeScript or JavaScript function. Choose how many jobs to run at once before picking a queue or host. Try a stock forecast locally when choosing a worker for a serverless app, then compare a staged copy offline. Return HTTP 202, check the original input after a lost reply, resume a saved SQLite job, keep a Docker volume across restarts or retry a CSV export.
---

# Run a Node.js calculation or CSV export after a restart

Keep quick work inline. Fix slow queries or reuse an existing worker. For a lost reply, skip setup. Keep the original queue, ID and exact input. For a CLI request [check the original bytes](#did-the-request-save). For an invoice POST see [HTTP recovery](#recover-a-lost-http-reply). For a `/reports/:id` POST use its [confirm route](#recover-or-change-the-function). Stop on any rejected request, even if older instructions continue.

For Docker or Compose, go to **Keep the queue when a container is replaced** before any setup or container change. For CSV, go to **Try a CSV retry**. Use Node 24.24+ on 24.x or 26.15.1+ on 26.x and npm 11. Keep 0.6.x queues on patched Node 24. Update the runtime before opening an existing queue. Keep its original files. Use private persistent disk and synthetic data. Confirm downloads and file creation. Stop on errors. Never overwrite files.

No queue or host yet? [Decide how many jobs must overlap](#decide-how-many-jobs-must-overlap) first. For your own function, [check that Node can load it](#use-an-existing-typescript-or-javascript-function) before saving a request. For a first serverless worker, try the [stock forecast](#forecast-stock-for-a-serverless-app). For an editable HTTP handler, start with [invoices](#start-with-an-editable-typescript-example).

## Decide how many jobs must overlap

The [browser demo](https://primitivesystemsdev.github.io/examples/) needs no install. With permission to download the package, run this synthetic replay.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.18.0 --size 60000 4 --demo
```

Each of six reports is due 60 seconds after it arrives. A slot runs one job at a time. Expect `"firstOnTimeSlots":3`. With two slots, one report takes 62 seconds. With three, the slowest takes 45. More slots can't fix jobs counted in `lateEvenWithoutWaiting`.

Don't rely on a narrow pass. In [ten batches of six CSV exports](https://github.com/primitivesystemsdev/examples/blob/f415f17306d16ba444454a58d2aa19ae55582b37/worker-pilot/measure-exports.md), the replay left 1–12 ms to spare on a 200 ms deadline. Two workers with separate queues missed it in eight batches. [Replay your own timings](https://github.com/primitivesystemsdev/examples/blob/main/docs/how-many-background-workers.md#use-your-own-timings), then load-test that count.

Whatever the count, keep one worker per SQLite queue. If one is enough and your host keeps private disk, [use your function](#use-an-existing-typescript-or-javascript-function). For more, choose a queue where each job is claimed exclusively.

## Forecast stock for a serverless app

Run this on your machine. If your host discards local files, it can lose the SQLite queue. This trial needs no account or deployment. With permission to download the package and create files, start in a private directory without `forecast-worker/`.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.18.0 --init --forecast &&
cd forecast-worker &&
cat forecast.ts sample.json package.json first-job/job.json
```

Stop and review the files. The next commands save a request and run `forecast.ts` with your normal permissions. Get permission for both.

```sh
node first-job/worker.mjs request demo-1 < sample.json &&
node first-job/worker.mjs work-next --id demo-1 &&
node first-job/worker.mjs result demo-1
```

Expect `{"trials":10000,"stockouts":623,"totalShortfall":9774}`. Demand exceeded the 350 units in stock in 623 of the 10,000 simulated months. The total shortfall was 9,774 units. The seed is fixed and demand is synthetic.

### Compare a staged copy offline

This optional step copies the finished calculation into a new local directory. It uploads and deploys nothing. Stay in `forecast-worker/` and leave `forecast.ts`, `sample.json` and `first-job/` unchanged. Staging runs your trusted worker’s read-only `confirm` command on `demo-1`. Keep the original queue mounted.

With permission to create the copy, use Bash or Zsh. The completed ID is `demo-1` and the job name is `measure`.

```sh
umask 077
scratch=$(mktemp -d "${TMPDIR:-/tmp}/bring-job.XXXXXXXX") &&
stage="$scratch/review" &&
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.18.0 --stage-job demo-1 measure "$stage" < sample.json &&
cat "$stage/jobs/"*
```

Review all three files. The comparison runs the code with your permissions and a 30-second limit. With permission, continue in the same terminal so `$stage` stays set.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.18.0 --compare-job "$stage" < sample.json
```

Require `{"mode":"local","matchesSavedResult":true,"job":"measure"}`. Stop on any error. Keep `comparison.json` private and use a fresh path for each staging run.

To stage your own finished function, run from the directory containing `first-job/` with its completed ID and exact saved input. These limits apply.

- The source is a pure named export from one self-contained `.ts` file. The `.mts` invoice and named workers such as `first-job-v2/` are unsupported.
- Use a JSON object with 1–16 required fields. Start names with an ASCII letter and use at most 39 more ASCII letters, digits or underscores. Scalar values are booleans, strings of 1–100 UTF-16 code units or numbers from −1 billion to 1 billion.
- An array field holds 1–1,000 numbers or 1–1,000 flat records. Every record needs the same 1–16 fields and types, with no nested arrays or objects.
- Staging requires a saved result of at most 64 KiB of UTF-8 JSON. A local worker allows 256 KiB each way. For a hosted run, the whole JSON request including the `input` wrapper must fit in 256 KiB.

A match covers this one sample. Before accepting new inputs, tighten the parser and schema and test both. Deployment and paid runs each need separate approval.

After a match, you can [check one run's estimated credit hold](https://github.com/primitivesystemsdev/examples/blob/main/examples/first-worker-package/README.md#take-a-finished-calculation-to-a-serverless-app) against a limit. This local, preview-only check uses estimates that can go stale. It sets no spending cap and approves no run.

## Start with an editable TypeScript example

No function yet? Start in a trusted directory without `invoice-worker/`.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.18.0 --init --example &&
cd invoice-worker
```

Stay in `invoice-worker/` in every terminal. The parent may have its own queue. Check `report.mts` and `sample.json` (50, 75 and 125 cents). For CLI, skip to **Check the input**.

### Return HTTP 202

Review `route.mjs`, `route.test.mjs`, `first-job/job.json` and imports. With permission, test before editing. This uses a temporary queue without a server. Require two passes and exit 0.

```sh
node --test route.test.mjs
```

See `route.md`. From the parent, import `handleInvoiceRequest` from `./invoice-worker/route.mjs`. Pass the full unread Web Request and a stable unique owner string from server auth. Never accept a caller-supplied owner. Authenticate and rate-limit both POSTs and `GET /invoices/:id`. Register confirm explicitly.

1. With approval, `POST /invoices` as `application/json` with `{"id":"november","cents":[50,75,125]}`. Require `202` and `/invoices/november` in both `Location` and `statusUrl`.
2. With approval for all pending work, run `node first-job/worker.mjs serve` in another terminal on the same host (macOS/Linux). Don't use `november` as a CLI ID.
3. Only after a confirmed save, GET `statusUrl` as that owner. `GET /invoices/november` gives `202` while pending, then `200` with `result` equal to `{"count":3,"total":250}`. Stop with Ctrl-C.

### Recover a lost HTTP reply

Lost the reply or got `503 save_unknown`? Verify the original queue is mounted. For a handler generated by 0.12.0 or later, send `POST /invoices/requests/confirm` with the original JSON as the same owner. This read-only check runs no job and returns no total.

- Require `200` with `pending` or `succeeded`. Match `Location` and `statusUrl` to the expected path, e.g. `/invoices/november`, before a GET as that owner.
- `409 id_conflict` on either POST means different amounts, order or job definition. Stop. Don't poll or retry.
- `503 status_unknown` can mean a missing job, another owner or a failed read. Recheck later. Never poll on an unconfirmed save.

Updating the CLI leaves older routes unchanged. Confirm can return `404` even for saved work. Keep old URLs on the original route, client, worker and queue. Retry an uncertain `POST /invoices` there only with approval and the same owner, ID and amounts in order. A repeat can create work.

## Use an existing TypeScript or JavaScript function

Use a pure named ESM export Node can load directly. Accept and return JSON up to 256 KiB each. Async is fine. Include import extensions. Node ignores aliases and `tsconfig` paths.

Run `pwd` and confirm you are in the trusted package that owns the function, such as `apps/web`. From a workspace root, the same path can select an unrelated file. If `first-job/` exists, stop and inspect its `job.json`. Keep its files for pending work. For a different function, [use a named worker](#recover-or-change-the-function). Supply `sample.json` with a known answer. Substitute your `.ts`, `.mts` or `.mjs` entry and export. Use `.mts` in CommonJS and forward slashes in paths. For spaces, quote the entire argument.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.18.0 --init --from ./src/report.ts#buildReport
```

## Check the input and preview the result

Verify path, export and SHA-256 in `first-job/job.json`. Only the entry is pinned. Keep dependencies stable and SQLite private. Setup and this JSON check run no app code and save no requests. Require `ok: true`. Validate fields separately.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.18.0 --check-input < sample.json
```

Review the function, imports and top-level code. Get permission to run them. The module check, preview and pickup use normal permissions. Avoid secrets, network and outside effects. Logs and warnings can reveal data. Preview has no timeout or receipt.

Check imports in the worker environment. For workers generated before 0.15.0, skip `check-module`. Adapt the [manual import check](https://github.com/primitivesystemsdev/examples/blob/main/examples/first-job.md#check-the-module-before-saving-a-request) to the path and export in `job.json`. Expect exit 0 without a `loaded` message.

For workers generated by 0.15.0 or later, require exit 0 and `{"status":"loaded"}` before saving.

```sh
node first-job/worker.mjs check-module
```

This imports the pinned entry and checks the export without calling the function or opening the queue. Imports inside the function can still fail later.

If an alias such as `@/lib/rows` fails, finish any pending work with the original files before editing. Then import the real file with its extension, such as `./lib/rows.ts` from `src/report.ts`. If only a helper changed, rerun the check. If the entry changed, leave `first-job/` in place and repeat setup with an unused label such as `--name v2`. For separate state, [add a new volume too](#recover-or-change-the-function). Review `first-job-v2/job.json`. Use `first-job-v2` in every command and import below, starting with the module check. Once it passes, preview the result.

```sh
node first-job/worker.mjs preview < sample.json
```

Require `{"count":3,"total":250}` for invoices. The [larger sample](https://github.com/primitivesystemsdev/examples/tree/d455fb4add323a6ca56c431c106f99a16a1ebefa/examples/own-function) has 20 requests, `p95Ms` 260 and `overBudget` 2.

## Finish after the caller exits

Continue only after the module check passes. Get permission to save. Keep the exact bytes and a stable non-sensitive ID matching `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`. Use a fresh queue.

```sh
node first-job/worker.mjs request demo-1 < sample.json
```

After `pending` for `demo-1`, close the terminal. Return to the same directory. If you missed the reply, keep the same ID and input file.

### Did the request save?

For a function or invoice worker generated by 0.11.0 or later, compare the exact bytes, including whitespace, and the job definition. This command saves nothing.

```sh
node first-job/worker.mjs confirm demo-1 < sample.json
```

Inspect the JSON. Never chain `confirm` to another command with `&&`. A conflict also exits 0.

- `pending` for the expected ID confirms the save. Check the original entry and dependencies separately. With the worker stopped and permission to run that ID, use the pickup below.
- `succeeded` means the result is ready. Skip pickup and use `node first-job/worker.mjs result demo-1`.
- `conflict` means the bytes or job definition differ. Stop. Don't read the result. Use a new ID only for genuinely new work.
- If the command fails, nothing is confirmed. Check the original files, queue and mount. Don't resubmit to find out.

Older workers have no `confirm`. Installing a new CLI won't update them. An ID lookup with `status` can't establish which input was saved. Keep the original queue and use its verified receipt. Never create a replacement queue to recover a request.

```sh
node first-job/worker.mjs work-next --id demo-1 &&
node first-job/worker.mjs result demo-1
```

Require `succeeded` for `demo-1` and the preview value. Invoices give 23 bytes before the newline.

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

`--separate-state` requires CLI 0.10.0 or later. It works only with new function or invoice workers, not the CSV starter. Get permission to create files.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.18.0 --init --example --separate-state &&
cd invoice-worker
```

For your function, use `--init --from ./src/report.ts#buildReport --separate-state`. Only for a distinct new function beside an existing worker, put `--name v2` before the last flag. Use `first-job-v2` throughout and a new volume. With permission, pass the [module check](#check-the-input-and-preview-the-result) in the worker container before saving.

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

Use the new invoice queue with `serve` stopped. With permission to save, run this in the app container and require `pending`.

```sh
node first-job/worker.mjs request demo-1 < sample.json
```

Have the developer replace only the worker container, keeping the same code, volume and project name. Skip preparation. In the replacement, check the count and saved request.

```sh
node first-job/worker.mjs summary &&
node first-job/worker.mjs confirm demo-1 < sample.json
```

Continue only on `{"id":"demo-1","status":"pending"}`. A conflict exits 0. If the receipt differs, stop and inspect the mount.

```sh
node first-job/worker.mjs work-next --id demo-1 &&
node first-job/worker.mjs result demo-1
```

Require one pending job first, then `succeeded` and `{"count":3,"total":250}`. If any command fails, stop and use the table. Never prepare a replacement queue to recover a job.

For an optional complete setup, review the [Compose guide](https://github.com/primitivesystemsdev/examples/tree/main/examples/invoice-job/compose) before running it.

## Try a CSV retry before changing the project

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x and synthetic data. Review the [CLI and worker](https://github.com/primitivesystemsdev/examples/tree/d455fb4add323a6ca56c431c106f99a16a1ebefa/examples) first. With permission to download the pinned package using npm 11, run the local check.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.18.0 --json
```

For a reviewed checkout instead, set `cli="$PWD/examples/first-worker.mjs"` at its root and run `node "$cli" --json`. Both routes use temporary SQLite files and leave the project unchanged.

Require exit 0, `schemaVersion: 1`, `csvsEqual: true` and two cases. Both cases should show exits `[42, 0]` for a crash after commit and a successful retry. The same request ID saves one record. A changed ID saves two even though the CSV hashes match. Stop on an unexpected result.

## Create the worker only when requested

Review `examples/first-export/` in the source above. Use a private directory the developer chose where `first-export` does not exist and will not match a workspace pattern. Only run `--init` with permission to create the starter. Preserve any existing or partial directory. For the checkout route, replace the first line below with `node "$cli" --init &&`.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.18.0 --init &&
cd first-export &&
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
