# Check a hosted render against an approved PDF

The buyer closes the tab before the November statement is ready. If your server already runs [a local worker](README.md#return-the-pdf-after-the-app-exits), keep it. If it only handles short requests, rehearse saving a run and serving the right file when the buyer returns.

## Try the handoff offline

Use a disposable checkout containing [check-hosted.mjs](check-hosted.mjs) and Node 24.20 on 24.x. Start at the repository root. Only installation needs the network.

```sh
cd examples/statement-pdf &&
test -f ./check-hosted.mjs &&
test "$(npm prefix)" = "$(pwd -P)" &&
npm ci --ignore-scripts --no-audit --no-fund &&
npm install --workspaces=false --ignore-scripts --no-audit --no-fund --no-save @primitivesystemsdev/sdk@0.2.2 &&
node --test check-hosted.mjs
```

Expect two passing tests. The SDK talks to an in-memory API. The [job](jobs/statements.ts) renders 50 synthetic sites. No account, key or deployment is needed.

Compare with `node demo.mjs`. The reference digest covers **74,921 PDF bytes**. The SQLite worker's receipt covers 99,898 bytes of base64 JSON. This migration check requires a trusted reference. For unseen reports, design a separate check of the printed quantities before delivery.

## What happens if submission times out?

1. [prepareStatement](hosted.mjs) checks a development project's identity, active version, bundle digest, [manifest](jobs/statements.json), estimate and both available budgets. The simulated quote reserves (120 + 60) × 2 = 360 seconds. Its example rate of 100 micro-USD per second gives a maximum hold of $0.036. Review current pricing and approve a ceiling first. After settlement, check `run.costMicroUsd`.
2. Store the approval and exact plan once per account and revision in your persistent app database. Record the attempt before sending. Creation targets the active version by name. Stop if it could change between review and submission.
3. A missing reply leaves the outcome unknown. The test reopens SQLite, simulates separate approval for a first execution and repeats only the **saved input and key** in the same scope. Work can start if the original never arrived. Stop if permission, budget, version or key retention is uncertain. Never infer a match from history or use `runs.replay` to recover a receipt. See the [SDK recovery rules](https://github.com/primitivesystemsdev/typescript-sdk#what-can-i-do-after-a-lost-response).

## Serve the buyer's next GET

Look up the approved account and revision on the server. Return 404 if the row is missing. Decode the row’s approval, plan and create receipt from JSON first. Use a separate `Jobs` client for the approved origin with only `read` scope, `retries: 0` and a short per-request timeout.

```js
import { hostedStatementResponse } from "./hosted.mjs";
import { sqliteStatementLoader } from "./sqlite-loader.mjs";

// Inside the authenticated handler. Each load must see current permissions.
const load = sqliteStatementLoader(db, { viewerId: viewer.id, account, revision });
const saved = { idempotencyKey: row.plan.params.idempotencyKey, receipt: row.receipt };
return hostedStatementResponse(reader, row.approval, saved, load);
```

[Forward the Web response](README.md#send-the-result-through-express-5). Check again later for `202`. Stop on `409` for unresolved or unsuccessful work, `404` for denied or changed access, `410` for confirmed expiry and `503` for missing or inconsistent proof. Reading never starts work.

`output.artifactId` selects the file on that run. The commit receipt tracks a separate write. The reader verifies metadata, bytes, page count, title and current access. A second valid PDF with one changed quantity fails. Approved files are limited to 256 KiB. The SDK buffers the response before verification.
