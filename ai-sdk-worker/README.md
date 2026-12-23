# Give an AI SDK tool a background worker

An assistant proposes simulating 100,000 months of inventory demand. The user decides whether to spend credit. The app can close the chat as soon as it stores a run ID, then check the result after a restart.

This example uses [Vercel AI SDK 7 tool approval](https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling#tool-execution-approval), Node SQLite and Primitive SDK 0.2.1. The worker is the [inventory job](../jobs/inventory.ts). It needs no database access or model key.

## Run without an account

Use Node 24.20+ on the 24.x line. From this directory run

```sh
npm ci --ignore-scripts
node receipt-demo.ts
npm run check
npm test
```

The [demo](receipt-demo.ts) shows two ways an approved request can end. It closes and reopens SQLite between submission and recovery. Both cases stay in one Node process.

| What reached the app | What the owner can do next | Total submissions |
| --- | --- | --- |
| A run ID | Read the finished forecast without calling a model | 1 |
| No reply | Replay the approval and see `submission_unknown`. Check with the provider before taking further action | 1 |

Another user cannot open either request. Use the [approval skill](../skills/approved-job-receipt/SKILL.md) to adapt these checks to your app.

The test uses scripted tool calls and replaces HTTP in memory. The AI SDK dispatches the tools and the Primitive SDK builds requests. No model inference, credentials, deployment or compute credit is needed. Two approved continuations compete for one submission. The test closes and reopens SQLite, checks ownership and reads a synthetic result matching the [local simulation](../docs/inventory.md). It also drops a submission reply and checks that a duplicate continuation sends nothing. A separate fixture deliberately enables one internal HTTP retry. It loses the first reply and rejects the second attempt. SDK 0.2.1 keeps the outcome unknown because the first attempt might have succeeded.

## What if the browser never got the request ID?

The first response can get lost before approval. Generate an action ID with `crypto.randomUUID()` once on a deliberate click. Save it with the original input in the signed-in user's draft **before** asking the server to prepare the forecast. Resend that ID on retry. Give a second deliberate click its own ID even when the numbers match.

[prepareOnce](inventory-tools.ts) records the action and the request in one SQLite transaction. Four [concurrent callers](prepare-once.test.ts) using the same owner, action, input and target get the same request UUID. A changed input, job version or budget revision returns a conflict. A different owner has an independent request. If SQLite is busy, retry with the saved action after the writer finishes.

Keep the action mapping as long as a retry can arrive. A mapping whose request was removed still blocks reuse. Removing both records also removes that protection. Preparation neither grants approval nor sends a job. On a retry, load the saved chat or status before deciding whether to ask for approval. An unknown submission stays unknown.

## Connect a server

A user approves a forecast on Monday. You deploy a different model on Tuesday. Should the old chat be able to run it?

[The approval handler](inventory-tools.ts) saves the owner, input, project, environment, inventory version and budget revision together. Before submitting it checks the current server configuration and claims the saved request in one conditional update. [Try the two-turn test](test.ts). It changes the target with a chat open, restarts the app and tries to continue the old approval.

Use one server with a persistent SQLite database and autocommit. Keep the connection out of transactions while the tool runs. Use the client returned by `verifyTarget`, which sets `retries: 0`. The SDK default allows two internal retries. For multiple replicas, use a shared database with the same conditional update. Keep the project key on the server.

1. Authenticate the owner. Prepare one request per deliberate action. Save its UUID with the chat. Use `prepareOnce` for a retryable HTTP route. Plain `prepare` creates a fresh request every time.
2. In the first `generateText` call, spread `...request.settings()`. Save the server-generated messages and approval ID. Show the exact input, environment, version, retry policy and projected cost. Never accept approval from model text.
3. On a human decision, verify the owner, pending approval ID, saved request and input. Recheck the server target before offering a paid submission. Consume the decision once. Resume the saved messages with the AI SDK `tool-approval-response`. For approval spread `...request.settings(id)` on that continuation. For denial use `...request.settings()`. Never trust a client-supplied transcript or let the model choose the ID.
4. To check the result later, reconstruct `inventoryRequest` for the authenticated owner and saved ID. Call `await request.status()` directly to avoid another model turn. The status tool can also return the same bounded result to a model.

## Check the development deployment

Use a separately authorized [CLI session](https://primitivesystems.dev/docs/cli) to deploy the reviewed `inventory` job. Record the bundle digest from [your offline preview](../docs/validate-typescript.md). A development project key needs exactly read and run permissions. The job allows two 120-second attempts. Failed attempts can consume credit.

[verifyTarget](verify-target.ts) reads the key identity and deployed jobs. It checks the project, workspace, scopes, active version, timeout, attempts and expected digest. These are real reads when you supply a key. It never submits a run. The app must check the actual budget and change `budgetRevision` whenever its approved terms change.

```ts
import { DatabaseSync } from 'node:sqlite';
import { inventoryRequest, prepareOnce, type Target } from './inventory-tools.ts';
import { verifyTarget } from './verify-target.ts';

const db = new DatabaseSync('/private/persistent/inventory.db');
// config is trusted server configuration. owner comes from the session.
const { jobs, target } = await verifyTarget(config.key, config.reviewed);
const currentTarget = (): Target => ({
  project: config.reviewed.projectId,
  environment: 'development',
  inventoryVersion: config.reviewed.inventoryVersion,
  budgetRevision: config.reviewed.budgetRevision,
});

// actionId comes from the saved draft. On later turns, load the saved id.
const id = prepareOnce(db, owner, target,
  { seed: 41, stock: 300, trials: 100000 }, actionId);
const request = inventoryRequest(db, jobs, owner, id, currentTarget);
```

Read `config.reviewed` from current server state on every turn. Run the checks again immediately before the approval continuation. A deployment can still race the POST. The service chooses the active version when the request arrives. Coordinate deployments with submissions.

Older rows in `inventory_requests` have no approved target. This example leaves them untouched and uses a new table. Reconcile outstanding runs before migrating an existing app.

## Know when to stop

- `approval_stale` means the version or budget changed before the claim. No submission was made. Show the new terms and request a fresh decision. A different owner, project or environment cannot open the request.
- `version_mismatch` means the receipt or read did not match the approved version. A charge is possible. Keep the saved run ID, withhold the result and reconcile it. The example never retries the POST.
- `accepted` means the receipt was saved. Only `succeeded` with a validated result returns counts. The application decides how to deliver or retain them.
- `read_error` means the lookup failed. Retry the read. A missing or malformed successful output yields `result_unavailable`.
- `autocommit_required` means a SQLite transaction was open before the claim. The tool made no POST. End the transaction and check the saved request before offering a new approval.
- `submission_rejected` means the SDK reported an explicit rejection. The app records the refusal and keeps the request closed, even if the response suggests retrying. Review the cause before authorizing a separate action.
- `submission_unknown` covers a crash after claiming the request, a lost response, a malformed receipt or a failure to save it. The app deliberately makes no automatic second POST. Reconcile with the operator using the saved ID. Reusing the same key and payload can still create the first run if the service never received it. Only consider that within the service's deduplication window with explicit authorization for a possible launch. Never mint a fresh ID to resolve an uncertain outcome.
