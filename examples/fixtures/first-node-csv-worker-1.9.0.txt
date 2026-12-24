---
name: first-node-csv-worker
description: Build a first Node.js background worker in an empty folder or for an existing TypeScript or JavaScript function. Test an HTTP 202 invoice route, recover a lost reply, finish a SQLite job after the caller exits or retry a CSV export.
---

# Run a Node.js calculation or CSV export after a restart

Keep quick work inline. Fix slow queries or reuse an existing worker. For saved work, skip setup. Keep the original queue and ID. Stop on any rejected request, even if older instructions continue.

For CSV, go to **Try a CSV retry**. Use Node 24.24+ on 24.x or 26.15.1+ on 26.x and npm 11. Keep 0.6.x queues on patched Node 24. Update the runtime before opening an existing queue. Keep its original files. Use private persistent disk and synthetic data. Confirm downloads and file creation. Stop on errors. Never overwrite files.

## Start with an editable TypeScript example

No function yet? Start in a trusted directory without `invoice-worker/`.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.8.1 --init --example &&
cd invoice-worker
```

Stay in `invoice-worker/` in every terminal. The parent may have its own queue. Check `report.mts` and `sample.json` (50, 75 and 125 cents). For an API, test the generated route before editing. Otherwise skip to **Check the input**.

### Recover a lost HTTP reply

Review `route.mjs`, `route.test.mjs` and `first-job/job.json`. With permission, run this in the fresh 0.8.1 example. It uses a temporary queue and needs no web server.

```sh
node --test route.test.mjs
```

Require exit 0. After a lost reply and worker completion, repeating `POST /invoices` with the same owner, ID and amounts in order returns `202`. Each owner gets `200` and their own total from `GET /invoices/november`. Never poll after a rejected POST.

Use `route.md` to connect the handler to your app. Supply the owner from server authentication. To save a request yourself, skip to **Check the input**.

## Use an existing TypeScript or JavaScript function

Use a pure named ESM export Node can load directly. Accept and return JSON up to 256 KiB each. Async is fine. Include import extensions. Node ignores aliases and `tsconfig` paths.

In the trusted package, supply `sample.json` with a known answer. Substitute your `.ts`, `.mts` or `.mjs` entry and export. Use `.mts` in CommonJS and forward slashes in paths. For spaces, quote the entire argument.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.8.1 --init --from ./src/report.ts#buildReport
```

## Check the input and preview the result

Verify path, export and SHA-256 in `first-job/job.json`. Only the entry is pinned. Keep dependencies stable and SQLite private. Setup and this JSON check run no app code and save no requests. Require `ok: true`. Validate fields separately.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.8.1 --check-input < sample.json
```

Review the function, imports and top-level code. Get permission to run them. Preview and pickup use normal permissions. Avoid secrets, network and outside effects. Logs and warnings can reveal data. Preview has no timeout or receipt.

```sh
node first-job/worker.mjs preview < sample.json
```

Require `{"count":3,"total":250}` for invoices. The [larger sample](https://github.com/primitivesystemsdev/examples/tree/43535574de297380b40c4467b97c542262b58beb/examples/own-function) has 20 requests, `p95Ms` 260 and `overBudget` 2.

## Finish after the caller exits

Get permission to save. Keep the exact bytes and a stable non-sensitive ID matching `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`. Use a fresh queue.

```sh
node first-job/worker.mjs request demo-1 < sample.json
```

Stop on conflict. Changed input needs a new ID throughout. After `pending` for `demo-1`, close the terminal.

Reopen this directory. Run these POSIX commands together to verify the ID and input first.

```sh
node first-job/worker.mjs status demo-1 >/dev/null &&
node first-job/worker.mjs request demo-1 < sample.json &&
node first-job/worker.mjs work-next --id demo-1 &&
node first-job/worker.mjs result demo-1
```

Require `succeeded` for `demo-1` and the preview value. Invoices give 23 bytes before the newline.

### Check replay from a Node.js caller

Replay the same ID and bytes in a POSIX shell. Print only synthetic results.

```sh
node --input-type=module <<'JS'
import { readFile } from "node:fs/promises";
import { requestJob, readJobStatus, readJobResult } from "./first-job/client.mjs";

const id = "demo-1";
const saved = await requestJob(id, await readFile("sample.json"));
if (!saved.ok) throw Error(saved.outcome);
const status = await readJobStatus(id);
if (!status.ok) throw Error(status.outcome);
if (status.receipt.status !== "succeeded") throw Error("Still pending");
const result = await readJobResult(status.receipt);
if (!result.ok) throw Error(result.outcome);
console.log(JSON.stringify({ receipt: status.receipt, value: result.value }));
JS
```

Require the same receipt and value. The client verifies size and digest without execution. Fix arguments on `not_started`. On `unknown`, check status and retry only the same ID and exact bytes including line endings. Status alone cannot prove input.

### Keep a worker running across app restarts

On macOS or Linux, use one worker per queue on the app’s private disk. Each pickup has an empty environment. Use a quiet function that starts no processes.

Check `node first-job/worker.mjs pending`. Expect `{"ids":[],"more":false}`. With permission, start the loop in its own terminal. It runs all waiting requests in order. Avoid manual pickups until it stops.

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

### Recover or change the function

Errors, timeouts or unexpected output stop the loop with exit 1. Check status and pending IDs before restarting. A result may be saved. Work can repeat. To bypass a blocker, stop the loop and run `node first-job/worker.mjs work-next --id demo-1` for a reviewed ID. Fix the cause before resuming.

Finish pending work before edits. Workers since 0.4.0 reject new IDs on entry changes. Rerun the pinned CLI with an unused label, such as `--init --from ./report.mts#buildReport --name v2` in `invoice-worker/`. Use `first-job-v2/` for commands and imports. IDs in other queues start new work.

Report results and changed files. Single-user setup leaves the caller unchanged. Before server edits, agree on dispatch and owner checks for submission, status and results.

## Try a CSV retry before changing the project

Use Node 24.24+ on 24.x or 26.15.1+ on 26.x and synthetic data. Review the [CLI and worker](https://github.com/primitivesystemsdev/examples/tree/691886083fd218f9f97b01fe2da354ae21c160e6/examples) first. With permission to download the pinned package using npm 11, run the local check.

```sh
npx --ignore-scripts --yes @primitivesystemsdev/first-worker@0.8.1 --json
```

For a reviewed checkout instead, set `cli="$PWD/examples/first-worker.mjs"` at its root and run `node "$cli" --json`. Both routes use temporary SQLite files and leave the project unchanged.

Require exit 0, `schemaVersion: 1`, `csvsEqual: true` and two cases. Both cases should show exits `[42, 0]` for a crash after commit and a successful retry. The same request ID saves one record. A changed ID saves two even though the CSV hashes match. Stop on an unexpected result.

## Create the worker only when requested

Review `examples/first-export/` in the source above. Use a private directory the developer chose where `first-export` does not exist and will not match a workspace pattern. Only run `--init` with permission to create the starter. Preserve any existing or partial directory. For the checkout route, replace the first line below with `node "$cli" --init &&`.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.8.1 --init &&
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
