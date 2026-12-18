# Connect Primitive Systems to VS Code, GitHub Copilot CLI or Gemini CLI

Use **Streamable HTTP** at `https://primitivesystems.dev/mcp` to look up TypeScript job limits, find a Next.js example or estimate the cost of retries. The endpoint is public. It needs no Primitive account, header, local command or SDK. It cannot read your project, submit a job or buy credit.

Review the [connection and data policy](documentation-privacy.md) first. Use synthetic examples. Keep project secrets, real job inputs and customer records out of requests. Your editor or agent may have other tools and separate sign-in requirements.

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

To disconnect, remove only the `primitiveDocs` entry you added and restart the client. [Claude, Codex, Claude Code and Context7 instructions](plugins.md)
