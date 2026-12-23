# Give an AI SDK tool a background worker

An assistant proposes simulating 100,000 months of inventory demand. The user decides whether to spend credit. The app can close the chat as soon as it stores a run ID, then check the result after a restart.

This example uses [Vercel AI SDK 7 tool approval](https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling#tool-execution-approval), Node SQLite and the published Primitive SDK. The worker is the [inventory job](../jobs/inventory.ts). It needs no database access or model key.

## Run without an account

From this directory with Node 24.20+ on the 24.x line:

```sh
npm ci --ignore-scripts
npm run check
npm test
```

The test uses scripted tool calls and replaces HTTP in memory. The AI SDK dispatches the tools and the Primitive SDK builds requests. No model inference, credentials, deployment or compute credit is needed. Two approved continuations compete for one submission. The test closes and reopens SQLite, checks ownership and reads a synthetic result matching the [local simulation](../docs/inventory.md). It also drops a submission reply and checks that a repeat cannot silently start new work.

## Connect a server

Review [inventory-tools.ts](inventory-tools.ts) and [the two-turn test](test.ts). Keep one private database per project and environment on a persistent disk. This example assumes a single server with SQLite autocommit. For multiple replicas use a shared transactional database with the same conditional update.

1. Authenticate the user. Prepare a request **once per deliberate action**, save its ID with the chat and show the exact input. Reuse that ID on refresh or retry. If the action originates in a retryable HTTP route, enforce a unique owner and client action ID in the app before calling `prepare`.
2. In the initial `generateText` call spread `...request.settings()`. Save the server-generated messages and approval ID. Display the job name, input, target environment and projected cost. Never accept an approval from model text.
3. On a human decision verify the authenticated owner, pending approval ID, saved request and input. Consume the decision once. Resume with the saved messages plus the AI SDK `tool-approval-response`. Only for approval spread `...request.settings(id)` on this continuation. For denial use `...request.settings()`. Both settings request human approval for new submissions via `toolApproval`. Never pass a client-supplied transcript or use a model argument for `id`.
4. On a later request reconstruct `inventoryRequest` with the authenticated owner and saved ID. Call `await request.status()` directly to avoid another model turn. The status tool can also fetch the same bounded summary if the user wants to share it with the model.

```ts
import { DatabaseSync } from 'node:sqlite';
import { Jobs } from '@primitivesystemsdev/sdk';
import { inventoryRequest, prepare } from './inventory-tools.ts';

const db = new DatabaseSync('/private/persistent/inventory.db');
const jobs = new Jobs({
  baseUrl: 'https://primitivesystems.dev',
  apiKey: process.env.JOBS_API_KEY,
  retries: 0,
});

// owner comes from the server session. Persist id before the first model call.
const id = prepare(db, owner, { seed: 41, stock: 300, trials: 100000 });
const request = inventoryRequest(db, jobs, owner, id);
```

For a real deployment, use a separately authorized [CLI session](https://primitivesystems.dev/docs/cli) to deploy the existing `inventory` job before offering it. Restrict the application key to read and run. Verify the active version and budget. The job allows two 120-second attempts. Launches may consume credit even on failure. The provider selects the active version at submission, so invalidate pending approvals if the deployment or price changes.

## Know when to stop

- `accepted` means the receipt was saved. Only `succeeded` with a validated result returns counts. The application decides how to deliver or retain them.
- `read_error` means the lookup failed. Retry the read. A missing or malformed successful output yields `result_unavailable`.
- `submission_unknown` covers a crash after claiming the request, a rejected submission or a lost response. The app deliberately makes no automatic second POST. Reconcile with the operator using the saved ID. Reusing the same key and payload can still create the first run if the service never received it. Only consider that within the service's deduplication window with explicit authorization for a possible launch. Never mint a fresh ID to resolve an uncertain outcome.
