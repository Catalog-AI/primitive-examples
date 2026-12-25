# Run a worker behind an MCP task

**Already saved a job?** [Check one request over stdio](STATUS.md) without giving
the agent a submit tool or showing it the result. This works without the Tasks extension.

How do you return a tool response before a calculation finishes? This example
returns a task ID, lets the client check progress, and then returns the result
of a stock simulation on a separate Node worker thread.

Use a patched Node 24.24+ on the 24.x line and npm 11. From the repository root run

```sh
cd examples/mcp-tasks
npm ci --ignore-scripts
npm run demo
npm test
```

Only installation needs the internet. No model, account, external API key or
hosted run is involved. This example builds its own server. The public
[documentation MCP](../../docs/mcp.md) remains read-only.

If your client only supports ordinary tool calls,
[use the local worker](#run-without-the-tasks-extension).

If your app already saved the job, [expose just its status to a coding
assistant](invoice/README.md). That ordinary MCP tool can check one invoice
across restarts. It has no tool for submitting or running jobs.

## How do I let a Mastra agent wait for a report?

[Run the two Mastra clients](mastra/README.md) to choose what the agent sees.
One waits for a worker to finish and returns the forecast. The other checks
only the status. In both cases your app owns the single submission.

## Follow one task

1. The [client](demo.ts) negotiates MCP 2026-07-28 and checks for
   `io.modelcontextprotocol/tasks`. It calls `stock_risk` with 320 units.
   Both sides use the experimental [Tasks extension](https://modelcontextprotocol.io/extensions/tasks/overview)
   in the TypeScript SDK 2.6.0. Clients must opt in. Older Tasks APIs differ.
2. The [server](server.ts) permits one submission for the approved input.
   It creates a `working` task and returns its handle without waiting for a run.
   The task ID doubles as the idempotency key on the single Primitive SDK
   submission. The provider assigns a separate `run_…` ID.
3. `waitFor` polls `tasks/get` using the 100 ms hint. To make ordering visible,
   the [fixture](fixture.ts) holds the worker until the first working poll.
   The SDK client and MCP handler exchange HTTP requests in memory. Only the
   Primitive SDK uses a socket, to a temporary loopback server.
4. The [worker](worker.ts) runs the same [calculation](risk.ts) as the typed
   job. After the worker exits, the server checks the job, run ID, stock and
   result shape. The completed task carries the tool result inline.

The two printed task IDs should match. The fixed seed gives **26,805 shortages
in 100,000 months**. Each month has 30 independent daily draws of 0–20 units
and no restocking. This synthetic workload demonstrates the handoff.

## Teaching checks

- A client without the Tasks extension gets protocol error `-32021` before
  the server uses the approval or creates a watch.
- Try a different input in only the client. The server refuses it before
  submission. A repeat call also needs fresh approval.
- [Tests](demo.test.ts) distinguish a failed simulation (`completed` with
  `result.isError`) from a mismatched run (`failed` with a protocol error).
  Never assume task completion alone means the calculation succeeded.
- The 60-second TTL starts at task creation. Closing the example discards
  the in-memory store sooner. Expiry and cancellation stop the observer.
  They do not prove a provider run stopped. A missing reply might still
  represent accepted work. Reconcile it before allowing another submission.

This handler belongs to one trusted local session. Do not share it across
users. A deployed server needs durable task and approval storage, authenticated
owner checks on every operation, and recovery of the original input, target,
key and run ID after a restart. Keep execution and billing decisions outside
the model. The fixture exercises the SDK contract locally and omits hosting,
pricing and deployment.

## What if the MCP server exits?

For a job your app already submitted, run the [stdio restart check](restart/watch.test.ts)
from this directory.

```sh
node --test restart/watch.test.ts
```

Here the app keeps the receipt. The [stdio server](restart/server.ts) uses the
SDK's `TaskStore` interface to record a watch in SQLite. Its only tool,
`watch_stock`, takes no arguments and cannot submit work. Polling a working
watch reads the saved run. Cancelling the watch leaves the run alone.

The test closes the MCP client and server before releasing the worker.
A new process retrieves the result using the original task ID. Another
synthetic owner gets a “task not found” error. A second watch stays cancelled.
Expect two different process IDs and one provider POST.

The launcher supplies a trusted owner and a single run from the local fixture.
Treat the launcher and database as private. No user authentication is implemented.
Each watch expires after 60 seconds. The test removes its temporary directory
on exit. The app and provider stay alive throughout this check.

## Run without the Tasks extension

If your client times out on long tools or gets `-32021` from `stock_risk`,
try the [local server](local.ts). One tool saves a request and returns an ID.
Another reads the report. The simulation is quick here, so manual pickup
makes the handoff visible. From `examples/mcp-tasks` in a full checkout,
after installing dependencies, run the offline check.

```sh
node --test local.test.ts
```

The check discards the first reply, reopens the client and recovers the same
pending ID using only the read tool. It closes both sides before starting the
worker. A third session checks the saved result against its byte count and
SHA-256 digest. Expect 26,805 shortages in 100,000 simulated months. A second
test saves the same ID and JSON value with extra spaces. Both tools reject it
as a conflict, even after a report exists. The temporary queues are removed.

To use your own stdio client, review [the calculation](risk.ts) and create
a dedicated queue once with the [local CLI](../first-worker-package/README.md),
using worker 0.11.0.

```sh
node ../first-worker.mjs --init --from './risk.ts#runRisk'
```

1. Configure your client to launch a patched Node 24.24+ on the 24.x line with
   the absolute path to `local.ts` as its only argument. Approve the 320-unit
   simulation, then call `request_stock_report` with `{}` once. The server
   does not ask for approval, so your client or operator must.
2. Once you have a pending receipt for `stock-320`, you can close the client.
   From the same directory run `node first-job/worker.mjs work-next --id stock-320`.
3. Reconnect and call `read_stock_report` with `{"id":"stock-320"}`.
   It returns `pending` or the checked report. Reading never starts the worker.

### Recover a lost reply

Do not call `request_stock_report` again. Reconnect and call
`read_stock_report` with the original ID, `{"id":"stock-320"}`. The read tool
checks that ID against the exact request bytes fixed in `local.ts`. It never
submits or replays the request.

- For `pending`, continue from step 2. You know the original request is saved.
- For `succeeded`, use the returned report.
- A conflict means the ID belongs to different input bytes or a different
  job definition. Even whitespace counts. Stop and inspect the queue.
- An unknown outcome can mean a missing ID or an unreadable queue. Try
  the read again. If the answer stays unknown, stop and inspect the queue.
  The original submit may have worked.
- For any other error, stop and check the local setup.

Recovery needs the original ID, the same `first-job` queue, and unchanged
request bytes and job definition. It cannot restore a lost queue or show who
approved the request. If `first-job/client.mjs` lacks the checked helpers,
`local.ts` will not start. This example does not migrate older queues.

Use one trusted operator and one private disk. This sample has no login.
Closing the client leaves the request in SQLite. Only the separate worker
runs the simulation.

### Resume a report from Python

After the one-time queue setup above, use Python 3.11+ with the official
[MCP SDK](https://github.com/modelcontextprotocol/python-sdk) (`mcp`, tested
with 1.25.0). Keep Node on `PATH`. Each [client](stock_client.py) command
starts a local stdio server and closes it before returning.

Discover the tools, then run `request` only if you approve the simulation.

```sh
python stock_client.py tools
python stock_client.py request
```

Save the returned ID. If the reply is lost, do not run `request` again. Run
`python stock_client.py read stock-320`. If the status is `pending`, quit the
app and run the worker in another terminal from `examples/mcp-tasks`.

```sh
node first-job/worker.mjs work-next --id stock-320
```

Read from a fresh process. Expect `report.shortages` of `26805`.

```sh
python stock_client.py read stock-320
```

In an async app, import `stock` from `stock_client` and call
`await stock("read", saved_id)`. Check `status` before using `report`.
The helper raises `RuntimeError` on a tool error (`isError`). It does not say
whether the cause was a conflict or an unknown outcome, so do not submit again
in either case. A 30-second client timeout also leaves the outcome unknown.
Reading never resubmits.
