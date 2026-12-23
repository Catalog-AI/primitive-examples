---
name: first-node-csv-worker
description: Build a local Node.js worker for an existing TypeScript or JavaScript function or a first CSV export. Save a request in SQLite and verify that the background worker finishes it after the caller exits.
---

# Run a Node.js calculation or CSV export after a restart

Choose a function or CSV export. Keep short work inline. Fix slow queries first and reuse a worker that meets the deadline.

## Use an existing TypeScript or JavaScript function

Use Node 24.20+ on 24.x and npm 11. Choose a pure named ESM export (`.mjs`, `.mts` or `.ts`) Node can load directly. It takes one JSON value and returns plain JSON or a promise for it. Limit each to 256 KiB. Include extensions in relative imports. Node ignores bundler aliases and `tsconfig` paths.

Work in the trusted package. Substitute its file and export below. Use forward slashes. For spaces, quote the path and export together. Use synthetic `sample.json` with a known answer.

**Blank demo only.** With permission, create these files in a fresh private directory. Never replace existing files.

- `package.json` with `{"private":true,"type":"module"}`
- `sample.json` with `[100,200,240]`
- `src/report.ts`

```ts
export function buildReport(ms: number[]) {
  return { overBudget: ms.filter(n => n > 200).length };
}
```

For a saved request, skip setup. Check its ID in the original worker and follow its README. Installing a new CLI leaves old workers unchanged. Use a fresh 0.5.0 function worker for `serve` and `readJobResult`.

For a new queue, confirm permission to download the CLI, create `first-job/` and save the sample. Never overwrite a worker.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.5.0 --init --from ./src/report.ts#buildReport
```

Verify the path, export and entry SHA-256 in `first-job/job.json`. Only the entry is pinned. Keep dependencies unchanged and `first-job/requests.sqlite` private.

Reserve `report-1` for this fresh demo. For real work, save a stable, non-sensitive ID and the original bytes before submitting. Start with a letter or digit. Use 1–64 ASCII letters, digits, dots, underscores or hyphens.

```sh
node first-job/worker.mjs request report-1 < sample.json
node first-job/worker.mjs status report-1
```

Stop on an ID conflict. After `pending`, close the terminal. Before running the code, review the function, top-level code and imports and get permission. Both pickup modes have local permissions. Avoid secrets, network calls and external effects. Reopen the same directory and pick up the oldest request.

```sh
node first-job/worker.mjs work-next
node first-job/worker.mjs status report-1
node first-job/worker.mjs result report-1
```

Require `succeeded` for `report-1`. Compare the stored result before replay. Expect `{"overBudget":1}` for the blank demo. For the [larger sample](https://github.com/primitivesystemsdev/examples/tree/43535574de297380b40c4467b97c542262b58beb/examples/own-function), expect 20 requests, `p95Ms` 260 and `overBudget` 2.

### Check replay from a Node.js caller

Replay only the original ID and bytes from a POSIX shell. Print only synthetic results.

```sh
node --input-type=module <<'JS'
import { readFile } from "node:fs/promises";
import { requestJob, readJobStatus, readJobResult } from "./first-job/client.mjs";

const id = "report-1";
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

Expect the same receipt and value. The client checks the result size and digest without running the function. On `not_started`, fix the arguments. On `unknown`, check status and retry only with the same ID and identical bytes, including line endings. Status alone cannot prove the input.

### Keep a worker running across app restarts

On macOS or Linux, run one foreground worker per queue on the same private, persistent disk as the app. Each pickup gets an empty environment. Use a quiet function that starts no processes.

Check `node first-job/worker.mjs pending`. Expect `{"ids":[],"more":false}` in this demo. The loop picks up every waiting request, oldest first. With permission, start it from the app root in its own terminal. Leave it open and avoid manual pickups while it runs.

```sh
node first-job/worker.mjs serve --timeout-ms 120000
```

After `Ready`, submit a new job with a fresh ID from a second terminal in the same directory. Close that terminal.

```sh
node first-job/worker.mjs request report-2 < sample.json
```

An idle worker waits up to 10 seconds between checks. After `Completed 1.`, reopen the second terminal in the app root and check the ID. The count alone cannot identify a job.

```sh
node first-job/worker.mjs status report-2
node first-job/worker.mjs result report-2
```

Expect `succeeded` and the same sample result. Press Ctrl-C in the worker terminal. In this demo, wait for `Stopped after 1 completed.` Ctrl-C and SIGTERM stop new pickups. A running call keeps its original time limit, including startup. This example allows two minutes. The default is 30 seconds.

### Recover or change the function

An error, timeout or unexpected output stops the loop with exit code 1. A result might already be saved. Check status and pending IDs before restarting. Retries can repeat a calculation. If an older request blocks pickup, stop the loop and select a reviewed ID with `node first-job/worker.mjs work-next --id report-1`. Fix the cause before resuming.

After an edit, preserve the original code for pending IDs. Workers created with 0.4.0 or 0.5.0 reject new IDs if the entry changes. For a different calculation, append `--name v2` to setup only if that label is unused. Use `first-job-v2/` for commands and client imports, including `node first-job-v2/worker.mjs serve` for a new 0.5.0 worker. Keep directory, ID and bytes together. An ID in another queue starts new work.

Show results and changed files. Setup leaves the caller untouched. This local worker serves one user. Before editing a server, agree on dispatch and owner checks for submission, status and result reads.

## Try a CSV retry before changing the project

Use Node 24.20+ on the 24.x line and synthetic data. The skill contains only this guide. Review the [CLI and worker](https://github.com/primitivesystemsdev/examples/tree/de4078e1823e2624322a10f493e94342027293ef/examples) first. With permission to download the pinned package using npm 11, run the local check.

```sh
npx --ignore-scripts --yes @primitivesystemsdev/first-worker@0.1.1 --json
```

For a reviewed checkout instead, set `cli="$PWD/examples/first-worker.mjs"` at its root and run `node "$cli" --json`. Both routes use temporary SQLite files and leave the project unchanged.

Require exit 0, `schemaVersion: 1`, `csvsEqual: true` and two cases. Both cases should show exits `[42, 0]` for a crash after commit and a successful retry. The same request ID saves one record. A changed ID saves two even though the CSV hashes match. Stop on an unexpected result.

## Create the worker only when requested

Review `examples/first-export/` in the source above. Use a private directory the developer chose where `first-export` does not exist and will not match a workspace pattern. Only run `--init` with permission to create the starter. Preserve any existing or partial directory. For the checkout route, replace the first line below with `node "$cli" --init &&`.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.1.1 --init &&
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

Stay local if the host can run the work reliably. For a self-contained calculation that needs to outlive the host, compare `jobs/csv-export.ts` with the SQLite version. With permission to install dependencies in the fresh starter, run `npm install --workspaces=false --ignore-scripts --save-exact @primitivesystemsdev/sdk@0.2.0`, then `node --test verify-job.mjs`. This checks the streamed CSV, manifest and cancellation offline after installation.

The hosted job receives only the month. It cannot open the app database or call external APIs. Hosting requires separate setup and authorization and can consume credit. Report what ran locally, what files changed and what still needs verification. Keep deployment, credentials and paid runs out of the exercise.
