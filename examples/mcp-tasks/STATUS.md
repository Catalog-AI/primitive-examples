# Let a coding agent check one background job over MCP

Can an agent tell you whether a job finished without seeing the result?
[This local stdio server](status.ts) offers a single tool, `check_job`. It
takes `{}` and returns just a status. There is no tool to submit work,
start a worker, list other jobs or download a result.

| Reply | What it tells you |
| --- | --- |
| `pending` | The job was saved. It may still be waiting for a worker. |
| `succeeded` | The job has a saved result. |
| `conflict` | The ID was saved with different bytes or a different job definition. |
| `unknown` | The server couldn't confirm the approval or request. The job may still exist. |

On `conflict` or `unknown`, stop and investigate. Never submit a job to check
whether it was saved.

For a fresh job, [download the example](../agent-job/README.md#download-the-example).
It includes the worker and a local MCP client that calls `check_job`.

## Try it without a model

Use Bash or Zsh, npm 11 and Node 24.24+ on 24.x. The example keeps the app
and worker on one private disk. If you already have a saved request,
[keep its original directory](#use-an-existing-worker).

From the root of this repository, review [the server](status.ts) and
[the test client](check-status.ts). Install the pinned dependencies in a
new private directory outside the checkout. Setup downloads packages. It
doesn't run the forecast. Stop on any setup error.

```sh
cli="$PWD/examples/first-worker.mjs" &&
  project=$(mktemp -d "$HOME/worker-status.XXXXXXXX") &&
  cp examples/mcp-tasks/{package.json,package-lock.json,status.ts,check-status.ts} "$project" &&
  cd "$project" &&
  npm ci --workspaces=false --ignore-scripts --no-audit --no-fund &&
  node "$cli" --init --forecast &&
  cp status.ts forecast-worker/ &&
  pwd -P
```

Save the printed path. Start each block below from that folder. Review
`forecast-worker/forecast.ts`, `sample.json`, `route-demo.mjs` and `first-job/`.
Keep the directory private and out of Git. Use the synthetic sample only.
Skip the separate `demo-1` exercise.

As the operator, save the forecast once. If you lose the reply, skip to the
next step. Do not repeat the save.

```sh
(cd ./forecast-worker && node route-demo.mjs save)
```

### Choose the job the server can check

Give the server the request ID and the original bytes on disk. It will
check only this pair. These commands refuse to overwrite an existing approval.

```sh
(cd ./forecast-worker &&
  umask 077 && set -C &&
  test ! -e approved-input.json && test ! -L approved-input.json &&
  test ! -e approved-id.txt && test ! -L approved-id.txt &&
  cat sample.json > approved-input.json &&
  printf '%s\n' route-demo-1 > approved-id.txt)
```

### Check from a new terminal

```sh
node check-status.ts
```

Expect `{"status":"pending"}`. The client starts the MCP server, checks its
tool list, calls the tool once and exits. It needs no model, account or API
key. Once setup is complete this works offline.

Only after a pending reply, with no other worker on this job, finish the
forecast in a separate process.

```sh
(cd ./forecast-worker &&
  node first-job/worker.mjs work-checked route-demo-1 --timeout-ms 60000 < sample.json)
```

After the worker stops, even if it timed out, check again.

```sh
node check-status.ts
```

For a finished job expect `{"status":"succeeded"}`. The percentage and
raw result stay out of the tool response.

## Check the downloaded example in VS Code

If you unpacked the [agent example](../agent-job/README.md#download-the-example)
and approved the job, you can [check its status](../agent-job/editor/README.md)
without registering a server in your editor.

## Connect an MCP client

The local test above is enough to try both states. To connect your own
client, review the files, use a trusted project and check your client's
data policy. The client can see the configured paths. It may send tool
metadata and replies to a model provider.

For the sample, run this in the saved project folder. Keep the same shell
for the setup commands that follow.

```sh
node_bin=$(node -p 'process.execPath') &&
  server="$(pwd -P)/forecast-worker/status.ts" &&
  test -f "$server" &&
  printf '%s\n' "$node_bin" "$server"
```

For a client that accepts a command and arguments, use the first path as the
command and the second as its only argument. Call `check_job` with `{}`.

### Mastra Code

With the two paths above, print a project entry. This only prints JSON.

```sh
"$node_bin" - "$server" <<'NODE'
const server = process.argv[2];
const forecast = { command: process.execPath, args: [server] };
console.log(JSON.stringify({ mcpServers: { forecast } }, null, 2));
NODE
```

Review the paths. In a trusted project, add just the `forecast` entry under
`mcpServers` in [`.mastracode/mcp.json`](https://code.mastra.ai/configuration).
Keep other entries intact. Stop if the name or server is already configured.
The paths are local to your machine. Keep the file private and out of Git.

Start a new session and use `/mcp` to check the server. Ask for
`forecast_check_job` with `{}`. It should return only the status. You don't
need MCP Tasks for this check. To disconnect, remove just the entry you
added and start a new session.

[Try the client without a model](mastra/README.md#return-only-the-status)
or [wait for a shareable report](mastra/README.md#return-the-report)
if the agent needs the result.

### Claude Code

To enable the server locally for this project, first check that the name
`worker_check` is free. Then run

```sh
claude mcp add --transport stdio --scope local worker_check -- "$node_bin" "$server" &&
  claude mcp get worker_check
```

Look for a connected stdio server. To disconnect it from the same project, run

```sh
claude mcp remove --scope local worker_check
```

### Codex CLI

The CLI stores this registration in your Codex configuration. It can be
available outside this project. Use a dedicated profile for the synthetic
sample and check that the name is free before adding it.

```sh
codex mcp add worker_check -- "$node_bin" "$server" &&
  codex mcp get worker_check --json
```

Verify the two absolute paths. In a fresh session, check for one tool on
this server, `check_job`. Remove the entry from the same profile when done.

```sh
codex mcp remove worker_check
```

## Use an existing worker

For a trusted, single-user local queue, keep the original `first-job/`
with its client and worker. Check that its `client.mjs` exports
`readJobStatusChecked`. Copy `status.ts` beside `first-job/`.
Use `@modelcontextprotocol/server@2.6.0` and `zod@4.6.7` there or in
a parent directory. Point your client to this copy of `status.ts`.

The operator supplies two private, regular files beside `status.ts`.
Keep them out of source control, logs, backups shared with others and
container images.

- `approved-id.txt` contains one ID, optionally followed by a newline.
  Use 1–64 ASCII letters, digits, dots, underscores or hyphens. Start
  with a letter or digit.
- `approved-input.json` contains the exact original UTF-8 JSON, at most
  256 KiB. Even an extra space changes the request.

The server looks at both files when it starts and before and after each
lookup. Remove either file to revoke access. If a check detects a change,
it returns `unknown` until the server restarts, even if the files are
restored. To approve a different request, stop the server first.

**This limits the MCP tools only.** An agent with shell or filesystem access
as your user can still read the files or start a process. Restrict those
permissions separately. For a shared app, authenticate the caller and
[check the owner and revision on your server](../first-worker-package/README.md#return-202-for-your-own-function).

Each read starts a local Node helper. The ID can appear in the helper's
process arguments. Startup errors can include local paths. The SDK can
echo invalid tool arguments in validation errors. Keep private data out
of chat and tool arguments.

## Run the tests

From `examples/mcp-tasks` in a fresh checkout, run

```sh
npm ci --ignore-scripts --no-audit --no-fund &&
  node --test status.test.ts
```

The [tests](status.test.ts) use temporary queues and start the server
from another directory. They cover lost replies, mismatched bytes, changed
approval files and a fresh client after the worker finishes.
