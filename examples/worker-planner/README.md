# Compare worker counts before you choose hosting

A monthly report has to finish after the user closes the tab. Where should it run, and how many workers does it need? This local MCP server has one tool for each question.

| Question | Tool | Example |
| --- | --- | --- |
| Where should it run? | `choose_worker_placement` | [Try a local worker on one machine](#choose-where-a-job-runs) |
| How many workers? | `compare_worker_counts` | [The six sample reports need three workers to finish in a minute](#try-the-example) |

[Download version 1.1.0](#use-the-desktop-bundle) or [build it from source](#build-from-source). The [1.0.0 bundle](https://github.com/primitivesystemsdev/examples/releases/tag/worker-planner-v1.0.0) still works for sizing.

With two workers, the slowest report takes 62 seconds from arrival to finish. A third brings the slowest result down to 45. If the deadline were 44 seconds, adding workers wouldn't help. One job takes 45 seconds on its own.

The sizing tool compares one to 64 workers using [Primitive’s queue replay](https://www.npmjs.com/package/@primitivesystemsdev/first-worker/v/0.27.0). [Try the six reports in a browser](https://primitivesystemsdev.github.io/examples/) or use the tool inside a chat.

[Connect Codex, Claude Code, Copilot or Zed](#connect-a-coding-agent) · [MCP Registry listing](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.primitivesystemsdev%2Fworker-planner/versions/latest)

Using Gemini CLI? [Find Worker Planner in the extensions gallery](https://geminicli.com/extensions/?name=primitivesystemsdevprimitive-worker-planner) or [install version 1.1.0 for one project](https://github.com/primitivesystemsdev/primitive-worker-planner/blob/82195cfaa67fff044611c3f3b5786926f27185cf/README.md#install-for-a-project). Use `/mcp` to check for both tools. If you see only the sizing tool, check which version is installed.

## Use the desktop bundle

[Download the MCPB file](https://github.com/primitivesystemsdev/examples/releases/download/worker-planner-v1.1.0/primitive-worker-planner-1.1.0.mcpb). It’s an unsigned bundle with a local Node.js server and its chart. It needs Node 22.24.0 or newer. Review the files and verify the download before installing. On macOS, compare the first column with the hash below.

```sh
shasum -a 256 primitive-worker-planner-1.1.0.mcpb
# 263888267bb92a86da938d2a453cbdac29f14d873654fedb6bf7c8592ee84b12
```

In [Claude Desktop](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop), open **Settings → Desktop app → Extensions → Manage → Advanced settings → Install Extension**. Select the file if your organization allows it. Leave any signature requirements in place. Once installed, [choose where a job runs](#choose-where-a-job-runs) or [compare worker counts](#try-the-example).

## Connect a coding agent

In Claude Code you can [install the Worker Planner plugin](../../plugins/worker-planner/README.md) for one project. It upgrades separately, so check which tools your installed version lists. Choose either the plugin or the manual steps below.

You can use the [published bundle](https://github.com/primitivesystemsdev/examples/releases/tag/worker-planner-v1.1.0) without cloning the repo or installing npm packages. Use Bash or Zsh on macOS or Linux, Node 22.24.0 or newer, curl and unzip. Keep the files on the machine where the agent runs.

Review [the helper](https://github.com/primitivesystemsdev/examples/blob/d477fc27abf4fe3a719aa46ff08e6ecc3e96d075/examples/worker-planner/connect.mjs) and [the server](https://github.com/primitivesystemsdev/examples/blob/d477fc27abf4fe3a719aa46ff08e6ecc3e96d075/examples/worker-planner/server.mjs) first. The bundle is unsigned. Follow your organization's installation policy. The downloaded helper checks the server and chart against version 1.1.0 and prints settings. It never edits your configuration or starts the server.

Agreeing to install or connect the server is separate from approving a tool call. Neither one approves a deployment.

### Get the files

Start in a private directory where you can leave the new folder in place. Stop if any command fails. If you already [built from source](#build-from-source), [skip to the client commands](#print-one-configuration) and append `dist` to your command from `examples/worker-planner`. The 1.1.0 helper lists both tools in the Codex, Copilot and Zed permissions.

```sh
(
  set -e
  umask 077
  mkdir worker-planner-1.1.0 || exit 1
  cd worker-planner-1.1.0 || exit 1
  file=primitive-worker-planner-1.1.0.mcpb
  curl -qfsSL --proto '=https' --proto-redir '=https' -o "$file" \
    "https://github.com/primitivesystemsdev/examples/releases/download/worker-planner-v1.1.0/$file"
  curl -qfsSL --proto '=https' --proto-redir '=https' -o connect.mjs \
    https://raw.githubusercontent.com/primitivesystemsdev/examples/d477fc27abf4fe3a719aa46ff08e6ecc3e96d075/examples/worker-planner/connect.mjs
  check_files() {
    if command -v sha256sum >/dev/null; then sha256sum -c -
    else shasum -a 256 -c -
    fi
  }
  printf '%s\n' \
    '263888267bb92a86da938d2a453cbdac29f14d873654fedb6bf7c8592ee84b12  primitive-worker-planner-1.1.0.mcpb' \
    '51a938da6a75c7218629579745c4321ea802017e9e371cbb25df708ccd634373  connect.mjs' | check_files || exit 1
  unzip -qn "$file"
  pwd -P
)
```

### Print one configuration

From the new `worker-planner-1.1.0` folder, run one command. If you already have 1.0.0, keep the old folder until the host lists both tools from the new one. Review the absolute paths in the output. Keep these personal paths out of Git.

| Client | Command | Where to use the output |
| --- | --- | --- |
| [Codex](https://developers.openai.com/codex/mcp/) | `node connect.mjs codex` | Add the table to `.codex/config.toml` in a trusted project. Run `codex mcp get worker_planner --json` there to check the paths and tool list. |
| [Claude Code](https://code.claude.com/docs/en/cli-reference) | `node connect.mjs claude` | Save the JSON in a new private file outside your repo. From your project run `claude --mcp-config "/absolute/path/to/planner.json"` to use it for one session. |
| [VS Code with Copilot](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) | `node connect.mjs copilot` | For a private workspace use `.mcp.json` at the workspace root. The Copilot harness reads the `mcpServers` object. [Compare a preview with a saved forecast](../../docs/mcp-clients.md#does-my-forecast-need-a-background-job). |
| [Zed Agent](https://zed.dev/docs/ai/mcp#as-custom-servers) | `node connect.mjs zed` | [Add the local server and profile](#try-the-six-reports-in-zed) in your user settings. |

Preserve existing settings. For Claude Code and Copilot, merge just the `worker_planner` entry into `mcpServers`. If that name already exists, check what it runs first. Keep one copy in each client and review any approval requests.

Start a new session. Check that the host lists both `compare_worker_counts` and `choose_worker_placement`. [Try the report](#choose-where-a-job-runs) and expand the tool call to check which server answered. To disconnect, close the session and remove only the entry you added. If you move the files or update Node, print the paths again.

### Try the six reports in Zed

In the command palette, open **zed: open settings file**. In your user settings, merge only `context_servers.worker_planner` and `agent.profiles.worker_planner`. Stop if either name is taken. Saving can start Node locally. Zed can forward configured servers to external agents.

In **Settings → AI → MCP Servers**, check that `worker_planner` is active. In a Zed Agent thread, [cycle profiles](https://zed.dev/docs/ai/agent-profiles#switch-profiles) to **Worker Planner** to change just that thread. The Worker Planner profile selects both tools. Your approval rules still apply.

> Use `worker_planner` to call `compare_worker_counts` with `{"source":"example","deadlineMs":60000,"maxWorkers":4}`. How many workers finish every report on time?

Check that the tool returned three workers. With two, one report takes 62 seconds. To disconnect, switch back to your usual profile and remove only the two entries you added.

## Build from source

Use Bash or Zsh, npm 11 and Node 24.24+ on 24.x or 26.15.1+ on 26.x. Start at the root of a private checkout you trust. The install downloads public npm packages, so it needs internet access. The tests need no model or account.

```sh
cd examples/worker-planner &&
  npm ci --ignore-scripts --workspaces=false &&
  npm run build &&
  npm test &&
  npm run demo
```

The demo replays [four jobs](#use-your-own-timings) at three deadlines. Look for 2 workers, then 3, then two jobs that miss the deadline even without waiting. The last three answers [compare places to run a report](#choose-where-a-job-runs).

Keep the files in `dist/` together. The server loads `comparison.html` from beside `server.mjs`. Print the two absolute paths your MCP host needs.

```sh
node -p 'process.execPath'
node -p 'require("node:path").resolve("dist/server.mjs")'
```

## Connect your own build

In [VS Code](https://code.visualstudio.com/docs/agent-customization/mcp-servers), add a server and choose **Command (stdio)**. Use the first path as the executable and the second as its only argument. Quote paths containing spaces. Keep the configuration personal unless the team wants to share it.

For [Claude Desktop](https://modelcontextprotocol.io/docs/develop/connect-local-servers), put the same paths in `claude_desktop_config.json`. If it already contains servers, add only the `worker-planner` entry. Use either this entry or the desktop bundle.

```json
{
  "mcpServers": {
    "worker-planner": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/dist/server.mjs"]
    }
  }
}
```

The host starts the server over stdio, with no localhost address or credentials.

## Try the example

Ask your assistant to call `compare_worker_counts` with source `example`, `deadlineMs` 60000 and `maxWorkers` 4. Leave out `jobs`.

The answer is three workers. With two, one job is late and the longest total is 62,000 ms. With three, none are late and the longest total is 45,000 ms. Totals run from arrival to finish.

Hosts that support MCP Apps can show a chart with a slider. Others still get the text and structured result.

## Choose where a job runs

A report takes 90 seconds. The request times out after 10. There’s no queue yet. The app and worker can both write to the same private directory on persistent local disk. In version 1.1.0, ask your assistant to call `choose_worker_placement` with these seven fields.

```json
{
  "mayRunInRequest": false, "existingQueueMeetsDeadline": false,
  "mayRunInBrowser": false, "sharedPrivateDisk": true,
  "calculation": "standalone_typescript", "jobSize": "small", "data": "non_sensitive"
}
```

You should see a suggestion to use a local queue. Save the request and its owner before returning 202. Try it with one synthetic job. Stop the app, run the worker and reopen the same request. You should get one result.

The structured reply includes `path`, `reason`, `nextCheck` and a link in `guide`. The first matching row wins.

| Fact | Path |
| --- | --- |
| `existingQueueMeetsDeadline` is true | `existing_queue` |
| `mayRunInRequest` is true when the job fits the request budget and can stop with the request | `inline` |
| `mayRunInBrowser` is true when the browser can run the code, the user may see the code and data, and closing the tab may cancel the job | `browser` |
| `sharedPrivateDisk` is true when both processes can write to one private directory on the same machine’s persistent local disk | `local_worker` |
| `standalone_typescript`, `small` and `non_sensitive` all apply | `compare_hosted` compares a worker on your database with Primitive |
| Anything else | `database_queue` |

- For `calculation`, use `standalone_typescript` for JSON in and out with no network, side effects, filesystem or native dependencies. Otherwise use `other`.
- For `jobSize`, use `small` if the serialized job is at most 256 KiB including its wrapper, the result is at most 64 KiB and each attempt takes comfortably under an hour. Otherwise use `large` or `unknown`.
- For `data`, use `non_sensitive`, `sensitive` or `unknown`.

Run `npm run demo` from your [source build](#build-from-source) to try it without a model. The last three calls start with the report above, then set `sharedPrivateDisk` to `false`, then also set `data` to `unknown`. Look for a local queue, a comparison with hosted execution, then a database queue.

Send the labels only. Keep your code and data out of the conversation. [Check current limits and cost](../../docs/first-worker.md#choose-where-the-job-runs) before considering hosted execution. Uploads and deployments need separate approval.

## Use your own timings

Pass this to `compare_worker_counts`.

```json
{
  "source": "timings",
  "deadlineMs": 4000,
  "maxWorkers": 3,
  "jobs": [
    { "arrivalMs": 0, "runMs": 4000 },
    { "arrivalMs": 0, "runMs": 4000 },
    { "arrivalMs": 1000, "runMs": 2000 },
    { "arrivalMs": 9000, "runMs": 1000 }
  ]
}
```

| `deadlineMs` | `firstOnTimeSlots` |
| --- | --- |
| 3999 | `null` |
| 4000 | 3 |
| 5000 | 2 |

At 3999, two jobs run longer than the deadline, so `lateEvenWithoutWaiting` is 2. More workers can't fix that. If it is 0 and the answer is `null`, try a higher `maxWorkers`, up to 64.

Send 1 to 128 jobs in arrival order. Use relative times in whole milliseconds. The maximum for any time you supply is 86,400,000 ms. Leave queue wait out of `runMs`. A job that finishes exactly on the deadline counts as on time.

## Know what leaves your machine

The server reads no project or job files, makes no network requests and starts no jobs. Your MCP host sees your messages, the timings or seven placement values, and the results. It may send them to a model and keep them in chat history. Send only values you're happy to share, and don't paste code or records to answer the placement questions. Results omit the job list, but a maximum can still reveal one job's timing.

## Test the answer

The replay assumes an empty queue at the start and independent workers that run at a fixed speed. It leaves out startup, retries and contention for CPU, memory or a database. The same input always gives the same estimate, but real workers may be slower.

Before paying for hosting, [measure real CSV exports](../../worker-pilot/measure-exports.md) on your own machine. From the repository root, this command compares the replay with two real workers using synthetic data.

```sh
node worker-pilot/measure-exports.mjs --compare
```

Then [edit a TypeScript job](../../docs/first-worker.md) and time your own work. The [worker count guide](../../docs/how-many-background-workers.md) works through the example.
