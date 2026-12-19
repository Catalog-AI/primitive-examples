# Check job limits and costs from your coding agent

Use **Streamable HTTP** at `https://primitivesystems.dev/mcp` to look up TypeScript job limits, find a Next.js example or estimate the cost of retries. The endpoint is public. It needs no Primitive account, header, local command or SDK. It cannot read your project, submit a job or buy credit.

Review the [connection and data policy](documentation-privacy.md) first. Use synthetic examples. Keep project secrets, real job inputs and customer records out of requests. Your editor or agent may have other tools and separate sign-in requirements.

## Connect one project

Use either of the following setups if you want current documentation without installing the plugin or skills. Skip this step if the plugin already connects the same server. Check the publisher and URL before allowing tool calls. The estimates come from Primitive Systems. Compare them with the alternatives you already run.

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

### Check the answer

Try a synthetic question that gives the agent a reason to compare options.

> A serverless Next.js app runs two 20-minute TypeScript simulations each month. Each takes a seed and two numbers and returns a 2 MB private CSV. Compare a hosted job with my existing worker. Check the input, network and retention limits, estimate the compute bill, and explain how I would keep another account out. Which assumption would change your choice?

Check the tool history for `job_limits` and `estimate_job`. At the [published rate](field-guide.md#how-much-does-a-retry-cost), two 1,200-second launches cost **$0.24** before credits and tax. A retry adds another launch. If the work needs a direct database connection, keep that step in the app or a worker with database access. The [starter example](../saas-starter/README.md) shows how to verify file ownership and bytes after restarting the app. If the connection fails, use the [HTTP examples](mcp.md) to check the service independently.

## VS Code with Copilot or GitHub Copilot CLI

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

Merge this entry into `.gemini/settings.json` for a project or `~/.gemini/settings.json` for your user. Gemini CLI uses `httpUrl` for streaming HTTP and `url` for SSE. Leave tool approvals enabled.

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

## Check the answer

> Using only the public documentation tools, estimate one export with a 600-second timeout and up to two attempts. The first attempt ran for 600 seconds and the retry took 20 seconds. How much balance is held and what is the final usage? Could the job read my database directly?

Expect a **$0.132 hold** and **$0.066 usage** before credits and tax. The 20-second retry bills at the 60-second minimum. A hold reserves balance temporarily. Jobs have no general internet access. Read the source data in the app and send only a bounded, non-sensitive input. [Pricing](https://primitivesystems.dev/pricing) · [Runtime limits](https://primitivesystems.dev/limits)

To verify the API independently with Node 24, run `node examples/estimate-job.mjs` from the repository root. It checks the five tools and also prices [a 300-export batch](mcp.md). If the endpoint works and your client still cannot see the tools, check its active settings, enabled servers and organization policy. Respect policy restrictions. You can read the [Markdown guides](https://primitivesystems.dev/llms.txt) directly.

For Copilot and Gemini, remove only the `primitiveDocs` entry you added and restart the client to disconnect. [Plugin, skill and Context7 instructions](plugins.md)
