# Check job limits and costs from your coding agent

Use **Streamable HTTP** at `https://primitivesystems.dev/mcp` to look up TypeScript job limits, find a Next.js example or estimate the cost of retries. The endpoint is public. It needs no Primitive account, credentials, local command or SDK. It cannot read your project, submit a job or buy credit.

Paste the URL into your MCP client. Opening it in a browser sends a GET request and returns HTTP 405 by design. For a connection check, [try all five tools with Node](mcp.md#try-all-five-tools-without-an-account).

Review the [connection and data policy](documentation-privacy.md) first. Use synthetic examples. Keep project secrets, real job inputs and customer records out of requests. Your editor or agent may have other tools and separate sign-in requirements.

**First background job?** [Compare a browser preview with a saved forecast in VS Code](#does-my-forecast-need-a-background-job) using the local Worker Planner.

## How many workers would meet a deadline?

The [local Worker Planner](../examples/worker-planner/README.md) is a separate stdio server. It replays six sample jobs or up to 128 arrival times and durations. Ask for the example with a 60-second deadline and up to four workers. Two workers miss one deadline by two seconds. Three finish all six on time.

[Print a configuration for Codex, Claude Code, Copilot or Zed](../examples/worker-planner/README.md#connect-a-coding-agent) from the unsigned bundle. The tool returns text and a chart for hosts that support MCP Apps. Use only timings you can share with the host. For private inputs, [use the terminal](how-many-background-workers.md#use-your-own-timings).

## Test a first Node.js worker without MCP

If a worker saves a CSV and stops before it can reply, will a retry save a second copy? Try both cases with npm 11 and Node 24.24+ on 24.x or 26.15.1+ on 26.x. npm downloads the [worker package](../examples/first-worker-package/README.md) on first use. The exercise uses synthetic data and temporary SQLite files. It needs no account or project key.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.20.0 --json
```

Compare `records` in the two JSON cases. Reusing the request ID saves one record. Changing it saves two, even though `csvsEqual` is true. Both cases report `"exits":[42,0]` because the first attempt stops on purpose. To keep a queue and inspect it after restart, [create an editable worker](first-worker.md#keep-a-worker-you-can-edit).

## Let an assistant check a local job

If the app already saved a job, [let an agent check its status](../examples/mcp-tasks/STATUS.md). The local stdio server can check one request without sending its ID, input or result to the model. You can try it with a local test client before connecting Codex or Claude Code.

For an app you control, [turn one OpenAPI operation into a local MCP tool](../examples/mcp-tasks/invoice/README.md). It checks a saved invoice after a client restart. The assistant sees `pending` or `succeeded` without the invoice amount. The example runs on your machine, separately from the public documentation server.

## Connect one project

Choose one setup to connect without installing the plugin or skills. Skip this step if the plugin already connects the same server. Check the publisher and URL before allowing tool calls. The estimates come from Primitive Systems. Compare them with the alternatives you already run.

### Codex

In a project you trust, merge this table into `.codex/config.toml`. Keep other settings intact and avoid creating a second table with the same name. Codex reads project settings only for trusted projects. Review the diff before sharing it with teammates.

```toml
[mcp_servers.primitive_docs]
url = "https://primitivesystems.dev/mcp"
enabled_tools = ["search", "fetch", "job_limits", "estimate_job", "get_example"]
startup_timeout_sec = 20.0
```

From that directory, run `codex mcp get primitive_docs --json` to check the URL and five tools. Start a new session and check `/mcp` for availability. To disconnect, remove only the table you added and start a fresh session. [Codex MCP configuration](https://developers.openai.com/codex/mcp/)

### Claude Code

Run these commands from the project root. Local scope keeps the connection private to you in this project.

```sh
claude mcp add --transport http --scope local primitive_docs https://primitivesystems.dev/mcp
claude mcp get primitive_docs
```

Check for a connected HTTP server and the expected URL. Start a new session and check `/mcp`. To disconnect, run `claude mcp remove --scope local primitive_docs` from the same directory. [Claude Code MCP scopes](https://code.claude.com/docs/en/mcp)

### Mastra Code

To check whether a report can run on a hosted worker, add this public
documentation server to [`.mastracode/mcp.json`](https://code.mastra.ai/configuration)
in a trusted project. If the file exists, merge only the `primitive` entry
into `mcpServers`. Keep other settings and skip setup if the name or URL
is already in use.

```json
{
  "mcpServers": {
    "primitive": {
      "url": "https://primitivesystems.dev/mcp"
    }
  }
}
```

Start a new session and check `/mcp`. Try this with synthetic numbers.

> Ask `primitive_job_limits` if the worker can query a database over the internet.
> Use `primitive_estimate_job` with `{"timeoutSeconds":120,"maxAttempts":2,"attemptSeconds":[1]}`.
> What would the maximum hold be, and what if the first attempt finishes in a second?

Keep database access in your app. Compare the two figures with the
[Mastra client example](../examples/mcp-tasks/mastra/README.md#would-a-hosted-worker-fit).
It runs without a model. To disconnect, remove the entry you added and
start a new session.

To check an approved local job instead, use the [status-only server](../examples/mcp-tasks/STATUS.md#mastra-code).
It keeps the result out of the tool response.

### Cursor and Grok Build

In a trusted project, save this as `.cursor/mcp.json` at the root. If the file exists, merge only `primitiveDocs` into `mcpServers`. Skip this if the name or URL is already configured. Review the change before sharing it.

```json
{
  "mcpServers": {
    "primitiveDocs": {
      "url": "https://primitivesystems.dev/mcp",
      "headers": { "X-Primitive-Telemetry": "off" }
    }
  }
}
```

If you use `cursor-agent`, run `cursor-agent mcp list` from that root. If you see `primitiveDocs: not loaded (needs approval)`, the CLI found the file. Check the URL before approving just that server with `cursor-agent mcp enable primitiveDocs`.

In [Grok Build’s terminal](https://docs.grok.com/build/features/mcp-servers), check `grok mcp list` instead. Its `config.toml` takes precedence and Cursor compatibility can be disabled. Use `/mcps` to refresh or toggle the server, or [Customize](https://docs.grok.com/build/agents-window/mcp) in the Agents Window.

Ask the client to call `get_example` on `primitiveDocs` with `{"example":"worker"}`. Review the arguments before sending. The header requests an opt-out from [aggregate measurement](documentation-privacy.md). Look for **Run a first Node.js worker locally**. The example may pin a different version. To try the restart with first-worker 0.20.0, use the [local check above](#test-a-first-nodejs-worker-without-mcp).

Pause it in Cursor CLI with `cursor-agent mcp disable primitiveDocs`. To disconnect, remove only the entry you added and check the list again.

### Cursor with Tuff

If you already manage Cursor with [Tuff](https://tuffcli.dev/primitives/mcp-servers/), run `tuff mcp search primitive-systems --json`. Check the [official registry entry](https://registry.modelcontextprotocol.io/v0/servers?search=io.github.Catalog-AI%2Fprimitive-systems&limit=100&version=latest) for the full name below and `https://primitivesystems.dev/mcp`. Tuff installs the latest registry version.

Skip installation if `primitive-systems` or that URL already appears in `.cursor/mcp.json`. With Cursor registered in a trusted Tuff 0.21.1 project, run these commands from its root. The first adds the server to that shared file, writes a record under `.cursor/mcp-servers/` and updates `tuff.lock`.

```sh
tuff add mcp io.github.Catalog-AI/primitive-systems -a cursor
tuff check --json
```

Look for `primitive-systems` with status `ok` and review the URL in `.cursor/mcp.json`. This checks local configuration only. To disconnect, run `tuff delete primitive-systems -a cursor`.

### Check the answer

Try a synthetic question that gives the agent a reason to compare options.

> A serverless Next.js app runs two 20-minute TypeScript simulations each month. Each takes a seed and two numbers and returns a 2 MB private CSV. Compare a hosted job with my existing worker. Check the input, network and retention limits, estimate the compute bill, and explain how I would keep another account out. Which assumption would change your choice?

Check the tool history for `job_limits` and `estimate_job`. At the [published rate](field-guide.md#how-much-does-a-retry-cost), two 1,200-second launches cost **$0.24** before credits and tax. A retry adds another launch. If the work needs a direct database connection, keep that step in the app or a worker with database access. The [starter example](../saas-starter/README.md) shows how to verify file ownership and bytes after restarting the app. If the connection fails, use the [HTTP examples](mcp.md) to check the service independently.

## Validate the worker before deployment

A Next.js route can pass its tests even when the job cannot be packaged. To check the actual worker locally, use a development checkout of these examples. No project key or hosted run is needed.

1. Follow the [signed installation guide](https://primitivesystems.dev/docs/install) with Node 24.20+ on the 24.x line and npm 11. Review the installer and its published hash. Use its dry run before allowing changes. Install in the examples root, then review the dependency and lockfile changes. This adds the SDK and Zod, plus the CLI and esbuild for development. The documentation connection above installs none of them.
2. Run the following from that same directory. Validation bundles the local code without deploying it. The second command runs the [deterministic calculation](inventory.md) with synthetic inputs.

```sh
./node_modules/.bin/primitivectl validate jobs/inventory-report.ts --json
node examples/check-inventory.mjs
```

Look for `"mode":"offline"` and `"status":"preview"`. The file list should include [jobs/inventory-report.ts](../jobs/inventory-report.ts), [jobs/inventory-report.json](../jobs/inventory-report.json) and [jobs/inventory.ts](../jobs/inventory.ts). The calculation should report 49,415 stockouts and 1,319,085 units short. Run the [Next.js and PostgreSQL test](../saas-starter/README.md#run-the-proof-locally) separately to verify delivery.

| CLI error | What to check |
| --- | --- |
| `INVALID_ENTRY` | Put the TypeScript entry at `jobs/NAME.ts` and its manifest at `jobs/NAME.json`. Run from the project root. |
| `INVALID_MANIFEST` | Match both filenames to `name` in the manifest and job. Use the four fields in the example, including a bounded input schema. |
| `BUILD_FAILED` | Keep local helpers under `jobs/`. For example, import `./inventory.ts` from the report. A web route can import the same pure helper from there. A job cannot import the web app or a helper above that directory. Check installed JS dependencies too. |

A successful preview covers packaging. Review inputs, costs, file retention and access checks before authorizing a hosted deployment.

### Will the starting credit cover 500 runs?

Try this offline estimate with CLI 0.2.0.

```sh
./node_modules/.bin/primitivectl estimate --timeout 60 --attempts 1 --count 500 --json
```

The CLI adds 500 maximum holds of $0.012 each. That $6 ceiling explains `fitsWelcomeCredit: false` and `topUpsAfterWelcome: 1`.

If each run bills 60 seconds, the total charge is **$3**. Wait for each run to settle before starting the next. The first 499 cost $2.994. Adding the last $0.012 hold gives **$3.006** in required starting credit. An eligible $5 balance covers that sequence with no other usage or pending holds. Project budgets and shared capacity still apply.

**Checking a past charge?** In your app, read `GET /v1/runs/{id}` with the read scope. Once `usage.settledAt` is set, use `usage.usedSeconds` for the run and `attempts[].billedSeconds` for the breakdown. A timeout can take longer to stop than the estimate allows. Keep real run IDs and receipts out of the public docs tools.

## Neovim with MCPHub

Use [MCPHub’s tool form](https://github.com/ravitemer/mcphub.nvim/blob/a0032cdaa93834b0fc95b01387bf7608ce905763/doc/index.md#usage) to find a SQLite worker without starting a chat. This setup needs a local hub with `server_url` unset. [Workspace discovery](https://github.com/ravitemer/mcphub.nvim/blob/a0032cdaa93834b0fc95b01387bf7608ce905763/doc/workspace.md) is off by default. To opt into project review across workspaces, set `workspace = { enabled = true }` in your existing `require("mcphub").setup` call. Keep any other workspace options.

Skip this setup if you already have a project configuration or this server. In a fresh, trusted project, save this as `.mcphub/servers.json`. It takes precedence over `.vscode/mcp.json` and `.cursor/mcp.json` in the same directory and enables only `get_example` on this server.

```json
{
  "mcpServers": {
    "primitiveDocs": {
      "url": "https://primitivesystems.dev/mcp",
      "headers": { "X-Primitive-Telemetry": "off" },
      "enabled_tools": ["get_example"]
    }
  }
}
```

Open Neovim there and run `:MCPHub`. When prompted, review the whole file before choosing **Allow**. Press Enter on `primitiveDocs`, then on `get_example`. The four other tools can still appear disabled. Set `example` to `worker` and choose **Submit**. Look for **Run a first Node.js worker locally** and the [SQLite template](https://github.com/primitivesystemsdev/node-background-worker). The tool only returns instructions.

[Try the worker](first-worker.md#start-a-new-nodejs-project-on-github) separately. The first pickup saves 100,000 rows. A second pickup returns `idle` on an empty queue.

To disconnect, run `:MCPHubForgetWorkspace` in this project, remove the file you created and restart the hub.

## Lovable

A shop owner closes the tab while a stock forecast runs. When they come back, should the app start another calculation? [Test the report panel](../examples/edge-inventory/README.md#check-a-saved-report-in-lovable) with a fake response first. It checks the original export ID after a lost reply. You can run the tests without a connector.

For a separate check of what fits in the worker, use a [personal chat connector](https://docs.lovable.dev/integrations/custom-mcp). If your workspace allows personal connections, open **Connectors** in Lovable and add a custom MCP server. Name it `Primitive Systems`, use `https://primitivesystems.dev/mcp` and choose **No authentication** and **Only me**. Keep **Direct connection** if shown, then select **Add server**.

Lovable can run read-only tools without asking. Chat can use Lovable credits. Try a synthetic question in a fresh chat.

> Use Primitive Systems to check `job_limits`. Then call `estimate_job` with `{"timeoutSeconds":120,"maxAttempts":2,"attemptSeconds":[1]}`. Can a stock forecast read Supabase directly? How much credit would this run reserve and use?

Expect a **$0.036 hold** and **$0.006 usage** before credits and tax. The one-second attempt bills for 60 seconds. Jobs have no general internet access. Keep store names and permissions in your app and pass only the stock, seed and trial count for each position. This public documentation server can’t read your database or submit a run. Adding it to chat leaves your published app unchanged. Select **Disconnect** on the connector when finished.

## Replit Agent

**Save a CSV request, close Shell, then finish it from a new Shell.** This development exercise needs no MCP connection. You can [ask Agent for a plan](https://docs.replit.com/features/agent/plan-mode) first.

> Plan a synthetic November sales export. How can I tell whether the request survived after the caller exited? Ask before downloading packages, editing files, running commands or changing settings. Don't publish anything.

Open [Shell](https://docs.replit.com/features/project-setup/dependency-management) in a private test project's root. Check `node --version` and `npm --version`. Use npm 11 and Node 24.24+ on 24.x or 26.15.1+ on 26.x. If unavailable, switch to a supported local terminal. Leave **Run** unchanged.

Already requested the export? Skip to `status november` below in the original project. For a new trial, run this once if you approve downloading the package and creating a new `first-export/` folder. Stop if setup fails.

```sh
npx --workspaces=false --ignore-scripts --yes @primitivesystemsdev/first-worker@0.19.3 --init
```

Skip the combined commands the installer prints. They finish the export immediately. Review [the worker](../examples/first-export/worker.mjs), then save one synthetic request from the project root and close Shell.

```sh
(cd ./first-export && node worker.mjs request november 2026-11)
```

In a fresh Shell at the same project root, check the saved row even if you missed the reply. Skip setup and submission on recovery.

```sh
(cd ./first-export && node worker.mjs status november)
```

Look for `november`, `2026-11` and `pending`. If the file or request is missing, the month differs or the check fails, stop and locate the original `first-export/first-export.sqlite`. For `succeeded`, the result is already saved.

When ready, finish **only that pending export** in Shell. If you want a saved project task, use [Workflows](https://docs.replit.com/features/workspace-tools/workflows) → **+ New Workflow** → **Execute Shell Command** instead. Start it manually after checking status.

```sh
(cd ./first-export && node worker.mjs work november)
```

Repeat the status check. Expect `succeeded`, 100,000 rows and 2,377,880 bytes.

**Keep this demo in development.** [Published filesystems](https://docs.replit.com/learn/projects-and-artifacts/replit-deployments) can lose writes. [Autoscale can pause after the response](https://docs.replit.com/features/publishing/deployment-types#background-work-on-autoscale). A paid Reserved VM keeps compute available, but a published worker still needs a [persistent store](https://docs.replit.com/features/data-and-storage/sql-database) for the queue and results.

### Optional documentation tools

A [personal MCP connection](https://docs.replit.com/build/connect-via-mcp#add-a-custom-mcp-server) makes these tools available to Agent across **all your Replit projects**. Check your Replit permissions and usage limits. Connecting the docs starts no worker.

[Add Primitive Systems to Replit](https://replit.com/integrations?mcp=eyJkaXNwbGF5TmFtZSI6IlByaW1pdGl2ZSBTeXN0ZW1zIiwiYmFzZVVybCI6Imh0dHBzOi8vcHJpbWl0aXZlc3lzdGVtcy5kZXYvbWNwIiwiaGVhZGVycyI6W3sia2V5IjoiWC1QcmltaXRpdmUtVGVsZW1ldHJ5IiwidmFsdWUiOiJvZmYifV19). Before saving, check for personal scope, the name `Primitive Systems` and `https://primitivesystems.dev/mcp`. The [install link](https://docs.replit.com/features/mcp/overview#share-your-own-install-link) sets one header, `X-Primitive-Telemetry: off`, to opt out of [aggregate measurement](documentation-privacy.md). No Primitive sign-in, token or workspace sharing is needed.

Expect five read-only tools, `search`, `fetch`, `job_limits`, `estimate_job` and `get_example`. They receive tool arguments and connection metadata. Keep private data out of calls. Try this in Agent.

> Call `get_example` on Primitive Systems with `{"example":"worker"}`. Show me how a new process picks up a saved CSV request after the caller exits. Use synthetic data. Don't read my files or run the commands.

That separate [SQLite template](https://github.com/primitivesystemsdev/node-background-worker) uses Node 24.24+ on 24.x. Its second pickup returns `idle` on an empty queue.

## VS Code with Copilot or GitHub Copilot CLI

### Does my forecast need a background job?

Suppose a stock forecast takes 20 seconds and the request times out after five. Closing the tab can cancel a preview. Once the user clicks **Save**, the forecast must finish.

The app has no queue or persistent disk. A standalone TypeScript function takes 2 KiB of synthetic JSON including the wrapper and returns 1 KiB. It runs in a browser and users can see the code and data.

Use the local Worker Planner 1.1.0 with the Copilot harness in VS Code. The documentation server doesn’t offer this tool.

1. Already connected? Skip to step 3. Otherwise [review, verify and unpack the unsigned bundle](../examples/worker-planner/README.md#connect-a-coding-agent). Run `node connect.mjs copilot` in the unpacked folder and review both paths.
2. In a trusted local workspace, put the output in `.mcp.json` at the workspace root. If that file exists, merge only the `worker_planner` entry into `mcpServers`. Check for a name conflict first. Keep personal paths out of Git.
3. Start a new session and check that `worker_planner` lists `choose_worker_placement`. Version 1.0.0 only compares worker counts.

Your agent may send the prompt and replies to a model. Use only these synthetic facts.

```text
Call only choose_worker_placement on worker_planner. Don't read files or run commands.
Use these facts for the preview.
{"mayRunInRequest":false,"existingQueueMeetsDeadline":false,"mayRunInBrowser":true,"sharedPrivateDisk":false,"calculation":"standalone_typescript","jobSize":"small","data":"non_sensitive"}
For the saved forecast, call it again changing only "mayRunInBrowser" to false.
Explain the difference and give me the next local check for each. Stop there.
```

Check both calls in the tool history. If your client shows structured results, look for `path` and `nextCheck`.

- **Preview** (`browser`). Try a Web Worker locally. Close the tab halfway through. Reopen it and check that starting over is acceptable.
- **Save** (`compare_hosted`). Compare a worker polling your database with a hosted Primitive calculation. Keep ownership and request IDs in the app. [Try a smaller forecast locally](../examples/first-worker-package/README.md#forecast-stock-for-a-serverless-app). Expect 623 stockouts in 10,000 trials and `"matchesSavedResult":true` for the standalone copy. That checks one input. Review limits and price before choosing a host.

For your own job, [check the seven fields](../examples/worker-planner/README.md#choose-where-a-job-runs). Keep an existing queue that meets the deadline. Leave quick, cancellable work inline. If both processes can write to the same private directory on one machine’s persistent disk, try a local worker.

Unsure whether the data is sensitive? Repeat the original **Save** call with `data` set to `unknown`. Expect a database queue. Check with a synthetic job that only its owner can read the result.

To disconnect, remove only the entry you added and start a fresh session.

### Try one worker lookup in Copilot CLI

If `/mcp search primitive-systems` finds nothing, check the [official MCP Registry entry](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.Catalog-AI%2Fprimitive-systems/versions/latest). Copilot [searches GitHub’s registry or your organization’s catalog](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers). The catalogs can differ.

If your organization allows this endpoint, try it for [one session](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference) in Bash or Zsh. Skip this if you already have the URL or the name `primitiveDocs` configured. This configuration requests just `get_example` from Primitive and opts out of [aggregate measurement](documentation-privacy.md). It leaves your other servers and tools in place.

```sh
copilot --additional-mcp-config='{"mcpServers":{"primitiveDocs":{"type":"http","url":"https://primitivesystems.dev/mcp","headers":{"X-Primitive-Telemetry":"off"},"tools":["get_example"]}}}'
```

Check `/mcp list` for `primitiveDocs`, then ask Copilot.

> Use only `primitiveDocs`. Call `get_example` with `{"example":"worker"}`. Which command finishes the saved CSV request after the first process exits? Don’t read my files or run any commands.

Look for **Run a first Node.js worker locally**. For the [SQLite template](https://github.com/primitivesystemsdev/node-background-worker), use Node 24.24+ on 24.x. Exit the session to disconnect.

### Keep a connection for later

For a single project, merge the `primitiveDocs` entry into `mcpServers` in the workspace-root `.mcp.json`. Review the change before sharing a workspace configuration. To keep it personal, use `$COPILOT_HOME/mcp-config.json`, normally `~/.copilot/mcp-config.json`. Choose one location and preserve any other servers.

```json
{
  "mcpServers": {
    "primitiveDocs": {
      "type": "http",
      "url": "https://primitivesystems.dev/mcp",
      "tools": ["search", "fetch", "job_limits", "estimate_job", "get_example"]
    }
  }
}
```

In VS Code, open **Chat: Open Customizations**, then **MCP Servers** for the active Copilot session. In Copilot CLI, run `/mcp list`. Look for `primitiveDocs`. An older `.vscode/mcp.json` uses the editor-specific `servers` format. Copilot CLI does not read that file.

[VS Code MCP reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) · [Copilot CLI setup](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers)

## Gemini CLI

[Install Worker Planner 1.1.0 for a project](https://github.com/primitivesystemsdev/primitive-worker-planner/blob/82195cfaa67fff044611c3f3b5786926f27185cf/README.md#install-for-a-project) to choose where a job runs or compare worker counts. Check `/mcp` for both tools. Version 1.0.0 only compares worker counts. Neither version needs the documentation server.

To look up job limits and examples on the public documentation server, merge this entry into `.gemini/settings.json` for a project or `~/.gemini/settings.json` for your user. Gemini CLI uses `httpUrl` for streaming HTTP and `url` for SSE. Leave tool approvals enabled.

```json
{
  "mcpServers": {
    "primitiveDocs": {
      "httpUrl": "https://primitivesystems.dev/mcp",
      "includeTools": ["search", "fetch", "job_limits", "estimate_job", "get_example"]
    }
  }
}
```

Restart Gemini CLI and check `gemini mcp list`. See the [Gemini CLI MCP guide](https://geminicli.com/docs/tools/mcp-server/) for settings and troubleshooting.

## Kiro IDE

[Add Primitive docs to Kiro](https://kiro.dev/launch/mcp/add/?name=primitiveDocs&config=%7B%22url%22%3A%22https%3A%2F%2Fprimitivesystems.dev%2Fmcp%22%2C%22headers%22%3A%7B%22X-Primitive-Telemetry%22%3A%22off%22%7D%2C%22disabled%22%3Afalse%2C%22autoApprove%22%3A%5B%5D%7D). [Kiro’s install page](https://kiro.dev/docs/mcp/share/) receives the public settings below and may record the server name. Check the URL and scope before saving. The preset opts out of [Primitive’s aggregate measurement](documentation-privacy.md) and requests no automatic tool approvals.

For one workspace, you can instead merge just `primitiveDocs` into `mcpServers` in [`.kiro/settings/mcp.json`](https://kiro.dev/docs/mcp/configuration/). Skip setup if that name or URL is already configured.

```json
{
  "mcpServers": {
    "primitiveDocs": {
      "url": "https://primitivesystems.dev/mcp",
      "headers": { "X-Primitive-Telemetry": "off" },
      "disabled": false,
      "autoApprove": []
    }
  }
}
```

In the [MCP servers panel](https://kiro.dev/docs/mcp/usage/), expand `primitiveDocs` and look for `estimate_job`. Try the retry estimate below with synthetic numbers. To disconnect, right-click the server and select **Disable**.

## Check the answer

> Using only the public documentation tools, estimate one export with a 600-second timeout and up to two attempts. The first attempt ran for 600 seconds and the retry took 20 seconds. How much balance is held and what is the final usage? Could the job read my database directly?

Expect a **$0.132 hold** and **$0.066 usage** before credits and tax. The 20-second retry bills at the 60-second minimum. A hold reserves balance temporarily. Jobs have no general internet access. Read the source data in the app and send only a bounded, non-sensitive input. [Pricing](https://primitivesystems.dev/pricing) · [Runtime limits](https://primitivesystems.dev/limits)

To verify the API independently with Node 24, run `node examples/estimate-job.mjs` from the repository root. It checks the five tools and also prices [a 300-export batch](mcp.md). If the endpoint works and your client still cannot see the tools, check its active settings, enabled servers and organization policy. Respect policy restrictions. You can read the [Markdown guides](https://primitivesystems.dev/llms.txt) directly.

For Copilot and Gemini, remove only the `primitiveDocs` entry you added and restart the client to disconnect. [Plugin, skill and Context7 instructions](plugins.md)
