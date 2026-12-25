# Compare worker counts in Claude Code

See how many workers your first queue needs to meet a deadline before you pay for hosting. This plugin adds one local tool, `compare_worker_counts`. You don't need a Primitive account or npm install.

## Review first

Claude Code downloads an **unsigned** MCPB from GitHub when it loads the server, then runs it with `node` from your PATH. Use Node 22.24.0 or newer.

Read the [plugin files](https://github.com/primitivesystemsdev/examples/tree/main/plugins/worker-planner), [server source](https://github.com/primitivesystemsdev/examples/blob/main/examples/worker-planner/server.mjs) and [published URL and checksum](https://github.com/primitivesystemsdev/examples/blob/main/examples/worker-planner/server.json). Keep organization policies and folder trust checks in place. To check the files yourself before running the server, use the [manual setup](https://github.com/primitivesystemsdev/examples/blob/main/examples/worker-planner/README.md#connect-a-coding-agent) instead.

## Install

Already connected the planner another way? Keep that setup and skip this install.

Run these in a project you trust. If you already use this marketplace, replace the `add` command with `claude plugin marketplace update primitive-tools`.

```sh
node --version
claude plugin marketplace add --scope local https://github.com/primitivesystemsdev/examples.git
claude plugin list --available --json
```

Find `worker-planner@primitive-tools` version `1.0.0` from `./plugins/worker-planner`, then enable it for yourself in this project.

```sh
claude plugin install --scope local worker-planner@primitive-tools
claude mcp list
```

Look for `plugin:worker-planner:primitive-worker-planner`. In an untrusted folder Claude Code may show `Not checked`. Use this list because `claude plugin details` may report `MCP servers (0)`. We checked installation and listing with Claude Code 2.1.353.

## Try six synthetic jobs

Start a new session, check `/mcp` for the tool, then paste this.

```text
Call only compare_worker_counts with source "example", deadlineMs 60000 and maxWorkers 4. Omit jobs. What’s the smallest worker count that meets the deadline, and how long is the longest wait with two?
```

Expect three workers. With two, the longest wait is 47 seconds and one job is late.

Change `deadlineMs` to `44000` and no count works. One job takes 45 seconds by itself.

## Use your own timings

Replace these numbers with timings you can share with your model provider.

```text
Call only compare_worker_counts with this input.
{"source":"timings","deadlineMs":4000,"maxWorkers":3,"jobs":[{"arrivalMs":0,"runMs":4000},{"arrivalMs":0,"runMs":4000},{"arrivalMs":1000,"runMs":2000},{"arrivalMs":9000,"runMs":1000}]}
```

Expect three workers. With two, the third job finishes 5 seconds after it arrives.

Results are estimates that leave out startup, retries and resource contention.

## Privacy

The server makes no network requests and reads no job files. Claude Code can send prompts, timings and results to your model provider and store them in chat history.

## Remove

```sh
claude plugin uninstall --scope local worker-planner@primitive-tools
```

If you added the marketplace locally just for this plugin, run `claude plugin marketplace remove --scope local primitive-tools`.

## Try it without Claude Code

[Replay the same reports in your browser](https://primitivesystemsdev.github.io/examples/). The calculator works offline once loaded.
