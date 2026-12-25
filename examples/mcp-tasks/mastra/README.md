# Add a long-running report tool to Mastra

A report job can outlast the tool call that asked for it. If a reply is lost,
the job may still have been accepted, and sending it again can run it twice.
Have your app submit once and save the receipt. Give Mastra a tool that only
reads that saved job.

| The agent needs | Use | MCP Tasks | Mastra test |
| --- | --- | --- | --- |
| The finished report | [`watch_stock`](../restart/server.ts) | Required | [watch.test.ts](watch.test.ts) |
| Only the job's status | [`check_job`](../status.ts) | Not needed | [status.test.ts](status.test.ts) |

Both tools take `{}` and neither can submit work. Choose status only when the
report should stay out of the agent's context.

## Run the tests

Use Bash or Zsh on macOS or Linux, Node 24.24+ on 24.x and npm 11. Start at the
root of a full Git checkout on a private local disk. Use trusted synthetic data
only. Stop on any error.

```sh
cd examples/mcp-tasks &&
  npm ci --workspaces=false --ignore-scripts --no-audit --no-fund &&
  cd mastra &&
  npm ci --workspaces=false --ignore-scripts --no-audit --no-fund &&
  npm test
```

Setup downloads dependencies, including `@mastra/mcp` 2.13.2 and `@mastra/core`
1.91.0 in this folder. Both tests call the tools directly through Mastra's `MCPClient`.
They run locally without a model, hosted job or account.

## Return the report

[watch.test.ts](watch.test.ts) has the client code. The app sends one POST with
`@primitivesystemsdev/sdk` to a loopback fixture. `MCPClient` starts the server
over stdio and opts in for that server with `tasks: { maxWaitMs: 6000 }`.
The first poll sees a queued job. Only then does the worker thread start.

`stock_watch_stock` returns 26,805 shortages over 100,000 months for a stock of
320. A fresh client then opens another read-only watch on the same receipt and
gets the same report. The app still sent only one POST.

After an interruption, a new watch never repeats the job. Cancelling a watch
does not cancel the submitted job. To resume the original task ID instead, see
the [low-level restart check](../README.md#what-if-the-mcp-server-exits).
MCP Tasks is experimental. Check the
[MCPClient reference](https://mastra.ai/reference/tools/mcp-client) when upgrading.

## Return only the status

[status.test.ts](status.test.ts) writes a `.mastracode/mcp.json` with absolute
paths in a temporary project. The test reads the entry into Mastra's
`MCPClient`, which launches the server. `forecast_check_job({})` reports `conflict` for changed bytes and
`pending` for the original. After a real local SQLite worker finishes, another
session sees `succeeded`. No reply includes an ID or the report.

The test does not start the Mastra Code app or change your configuration. See
[Mastra Code configuration](https://code.mastra.ai/configuration) or [print the configuration](../STATUS.md#mastra-code)
for [an existing worker](../STATUS.md#use-an-existing-worker).

## Would a hosted worker fit?

If the app runs on temporary disk, check where the calculation can run before
moving it. From this folder, review [limits.ts](limits.ts) and the
[connection policy](../../../docs/documentation-privacy.md). This optional
command contacts Primitive’s public documentation server over HTTPS. It sends
two fixed requests for runtime limits and a price estimate. It cannot start
a job or spend credit. Keep real inputs out of the example.

```sh
npm run limits
```

The sample allows two attempts of up to 120 seconds and estimates one attempt
that finishes in a second. Compare the maximum hold (`holdUsdPerRun`) with
the estimate for that one attempt (`chargeUsdPerRun`). Check the
[current pricing](https://primitivesystems.dev/pricing) before deciding.

If `internet` is false, query your database in the app. Pass only the small,
non-sensitive JSON needed for the calculation. Keep the worker on a networked
host if it needs a live connection. The local SQLite example needs a
persistent disk shared by the app and its worker.

## Adapt it to your app

1. Before submitting, save the owner, exact input and one idempotency key.
   Save the run ID when the reply arrives.
2. If the outcome is unknown, reconcile the original request using its saved
   key. Do not recreate it under a new key.
3. Take the owner from your authenticated session, never from tool input. Check
   it on the server for every read, watch and cancel. These samples have no
   login and serve one trusted local user, so do not share them across users.
4. Keep provider keys and owner context in the server process. Leave them out
   of prompts, tool arguments, tool results and committed configuration.
