---
name: first-node-csv-worker
description: Build a local Node.js worker for an existing TypeScript or JavaScript function or a first CSV export. Save a request in SQLite, finish it after the caller exits and verify the stored result before retrying.
---

# Run a Node.js calculation or CSV export after a restart

Choose the function path for existing code or the CSV path for a new export. If the query is the slow part, improve the query or use a database export first. If an existing worker meets the deadline, reuse it. A short calculation that fits the request can stay inline.

## Use an existing TypeScript or JavaScript function

Use Node 24.20+ on 24.x and npm 11. Choose a pure named ESM export from an `.mjs` file or a `.ts` file Node can load with type stripping. It takes one JSON value and returns plain JSON or a promise for it. Prepare a synthetic `sample.json` with a known answer. Keep input and result within 256 KiB each.

Run from the trusted package that owns the function. Use forward slashes and quote the whole path and export if it contains spaces. Plain Node needs explicit extensions and ignores bundler aliases and `tsconfig` paths. Never overwrite `first-job/`. For a previous request, skip setup and check its status by the saved ID first. Check that the task authorizes downloading the CLI, creating the directory and saving the sample in SQLite. Keep `first-job/requests.sqlite` private.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.2.0 --init --from ./src/report.ts#buildReport
```

Check the path, export name and entry SHA-256 in `first-job/job.json`. Keep dependencies unchanged as only the entry file is pinned. Save one request and confirm `pending` after the caller exits.

```sh
node first-job/worker.mjs request report-1 < sample.json
node first-job/worker.mjs status report-1
```

Review the module, its top-level code and imports. Run it only if the developer has authorized executing this code. Only `work-next` imports it, with normal local permissions including environment and network access. Use no secrets, network calls or external effects. In a second terminal at the same root, pick up the oldest pending request without supplying an ID.

```sh
node first-job/worker.mjs work-next
node first-job/worker.mjs status report-1
node first-job/worker.mjs result report-1
```

Require `succeeded` for `report-1` and compare the stored JSON with the expected answer before replaying. For the [sample report](https://github.com/primitivesystemsdev/examples/tree/43535574de297380b40c4467b97c542262b58beb/examples/own-function), expect 20 requests, `p95Ms` 260 and `overBudget` 2.

Replay the completed request with the same ID and UTF-8 file, including its original line endings. Expect the same receipt and then `idle` from `work-next` on this otherwise empty queue. Use a new ID for changed input.

After interruption, check status first. Retries and competing workers can repeat a pending calculation. Stop on mismatch or persistent failure. A failing request blocks later requests.

Show the result and changed files. Initialization leaves the caller untouched. Agree with the developer where to persist the ID and how to start the worker before editing the app. This single-user worker runs manually. No hosted run is needed.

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
