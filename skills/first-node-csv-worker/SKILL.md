---
name: first-node-csv-worker
description: Build a first local CSV export worker for a Node.js app. Persist a request in SQLite, finish it in a separate process, and test replay before adapting the calculation or considering a managed TypeScript job.
---

# Build a CSV export that survives a restart

Use this for implementation. If the query is the slow part, improve the query or use a database export first. If an existing worker meets the deadline, reuse it. A short calculation that fits the request can stay inline.

## Try the failure before changing the project

Use Node 24.20+ on the 24.x line and synthetic data. An installed skill includes only this guide. Use a reviewed [examples checkout](https://github.com/primitivesystemsdev/examples/tree/2efd2b171a179429b335c384891e65ee20b9030e) and set `cli="$PWD/examples/first-worker.mjs"` at its root. Review that file and `examples/worker-crash.mjs` before running them. If the source isn't available, give the developer the checkout link and commands, or obtain it within their download permissions.

Run `node "$cli" --json` for a local check. It uses temporary SQLite files and leaves the working directory unchanged. Require exit 0, `schemaVersion: 1`, `csvsEqual: true` and two cases. Both cases should show exits `[42, 0]` for a crash after commit and a successful retry. The same request ID saves one record. A changed ID saves two even though the CSV hashes match. Stop on an unexpected result.

## Create the worker only when requested

Switch to a private directory the developer chose, outside any package workspace, with no `first-export` entry. Review the starter under `examples/first-export/`. Only run `--init` with permission to create the starter. Preserve any existing or partial directory.

```sh
node "$cli" --init &&
cd first-export &&
node --test worker.test.mjs &&
node worker.mjs request november 2026-11 &&
node worker.mjs status november &&
node worker.mjs work november &&
node worker.mjs status november &&
node worker.mjs work november
```

Check that `pending` becomes `succeeded`. The repeated work should return the same digest, 100,000 rows and 2,377,880 bytes. Keep SQLite files and exports private.

Adapt `buildCsv` to the requested report. Bind its stable ID to an immutable input snapshot. Keep the conditional save and test concurrent workers, lost replies and changed input under the same ID. The starter runs manually for one local user. A web app also needs durable dispatch and owner checks at submission, status and download. Protect separate effects like sending email independently.

## Optional TypeScript comparison

Stay local if the host can run the work reliably. For a self-contained calculation that needs to outlive the host, compare `jobs/csv-export.ts` with the SQLite version. With permission to install dependencies in the fresh starter, run `npm install --ignore-scripts --save-exact @primitivesystemsdev/sdk@0.2.0`, then `node --test verify-job.mjs`. This checks the streamed CSV, manifest and cancellation offline after installation.

The hosted job receives only the month. It cannot open the app database or call external APIs. Hosting requires separate setup and authorization and can consume credit. Report what ran locally, what files changed and what still needs verification. Keep deployment, credentials and paid runs out of the exercise.
