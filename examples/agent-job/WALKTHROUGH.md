# Let a coding agent check one approved job

You approved a tool call in a chat app and closed it. Can your coding agent
look up just that job, without getting your data, submitting it or running it?

Yes, through one MCP tool. `check_job` takes `{}` and returns only a status.
Try it with a stock forecast. Save it once, lose the reply, check it from
another process, finish it separately and read the answer with a new agent.

The TanStack AI and OpenAI Agents SDK models are scripted. There is no model
provider, API key or account. After `npm ci`, everything runs offline.

**Already saved the job, or unsure?** Don't save again. Go to
[Recover](#recover).

## Does this fit?

Use it when your app and worker share one persistent local disk. If you already
have a job queue, keep it. Temporary serverless disks can lose jobs.

## 1. Set up

You need Bash or Zsh, Node 24.24+ on 24.x and npm 11. Unpack the kit into a new
private directory, keep it out of Git and open a terminal at its root, beside
this README. Review the manifest and lockfile, the three .mts files,
`check-status.ts` and everything under `forecast-worker/`, including
`status.ts`. This walkthrough starts in the unpacked ZIP.

```sh
test -f check-status.ts && test -f forecast-worker/status.ts &&
  node --version && npm --version &&
  npm ci --ignore-scripts --no-audit --no-fund --workspaces=false &&
  pwd -P
```

Check both versions and save the printed path. Stop on any error. Every block
below starts from that path, including in a new terminal.

## 2. Save once and lose the reply

`--approve` simulates your app's stored approval. TanStack AI pauses the tool
call, then resumes it. `/dev/null` drops the reply on purpose.

```sh
(cd ./forecast-worker && node ../demo.mts save --approve >/dev/null)
```

After the command exits, close the terminal. If you saw an error, go to
[Recover](#recover). Do not try another save.

## 3. Choose the one job MCP can check

Open a new terminal at the saved path. As the owner, approve the exact ID
`route-demo-1` and the exact bytes of the synthetic sample for status checks.
This is separate from the save approval and won't overwrite existing files.

```sh
(cd ./forecast-worker &&
  umask 077 && set -C &&
  test ! -e approved-input.json && test ! -L approved-input.json &&
  test ! -e approved-id.txt && test ! -L approved-id.txt &&
  cat sample.json > approved-input.json &&
  printf '%s\n' route-demo-1 > approved-id.txt)
```

## 4. Check over MCP

This test client starts the MCP server, calls `check_job` once and exits.

```sh
node check-status.ts
```

Expect `{"status":"pending"}`. The save worked even though you never saw its
reply. Pending doesn't tell you whether a worker has started.

## 5. Finish the job separately

Continue only if the status is `pending`, no other worker has this job and you
authorize the calculation. The MCP server has no tool to do this.

```sh
(cd ./forecast-worker &&
  node first-job/worker.mjs work-checked route-demo-1 --timeout-ms 60000 < sample.json)
```

Once the worker stops, even after a timeout, check again.

```sh
node check-status.ts
```

Expect `{"status":"succeeded"}`, with no percentage or input.

## 6. Read the answer with a new agent

The sample owner can read the result through a separate OpenAI Agents SDK
run. It only has a read tool and none of the earlier chat. The MCP tool
still gets no result data.

```sh
(cd ./forecast-worker && node ../forecast.mts read)
```

Expect `{"status":"succeeded","result":{"stockoutPercent":6.23}}`.

## Recover

Stay in the original directory. If you completed step 3, repeat the step 4
check. Otherwise, use this direct read. It needs no agent SDK or MCP approval,
but prints the raw sample counts, so run it yourself.

```sh
(cd ./forecast-worker && node route-demo.mjs read)
```

- `pending` means the job is saved. Go to step 5 only if no worker has it.
- `succeeded` means you can stop. The job is done.
- For `conflict`, `unknown` or any error, stop. The job may still exist. Keep the
  directory and original bytes, then investigate. Don't save or run it again.

## Connect your coding agent

Follow the [tested status client configuration](https://github.com/primitivesystemsdev/examples/blob/3b75555a6719d24ebb3eba906eeee6df1910fe4c/examples/mcp-tasks/STATUS.md#connect-an-mcp-client)
from this directory. Skip that guide's setup and save. Your real client may send
tool metadata and replies to its model provider.

**Only the MCP tool is restricted.** An agent with shell or file access
as your user can still read these files or start the worker. Restrict that
separately. To revoke status checks, remove either `approved-*` file.

The sample CLI shortcuts assume a trusted owner. Use only synthetic data. In a real app, authenticate each lookup and
give every user and revision its own key.

The included LICENSE file contains the MIT license.
