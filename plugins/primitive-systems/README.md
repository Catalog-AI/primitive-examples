# Primitive Systems

Decide whether a slow Next.js route needs a separate worker and which results must finish first. The two skills help you check whether a workload fits, estimate retry costs and tell a repeated write from a repeated attempt. Five public documentation tools search guides, fetch a page by ID, check current limits, retrieve examples and calculate estimates.

## Install in Claude Code

Review the [plugin files](https://github.com/primitivesystemsdev/examples/tree/main/plugins/primitive-systems) first. In Claude Code 2.1.275 or later, run this command inside the client.

```text
/plugin install primitive-systems --marketplace primitivesystemsdev/examples
```

Start a new session to load the skills. The [setup guide](https://github.com/primitivesystemsdev/examples/blob/main/docs/plugins.md#claude-code) covers the command line and the public documentation connector.

## Try it

In Claude Code, start with `/primitive-systems:primitive-background-jobs` and describe a synthetic workload. Give the time to acknowledge the request separately from the deadline to deliver each result. [Check the example arithmetic offline](https://github.com/primitivesystemsdev/examples/blob/main/docs/plugins.md#can-one-worker-finish-in-time).

- “Can one worker handle six 90-second reports starting now if two are due in 150 seconds and four more in ten minutes?”
- “My private CSV takes 30 minutes. Which parts belong in Next.js?”
- “Estimate 270 ten-minute jobs and another 30 with a 20-second retry each. How much balance must be available per job?”
- “Two attempts produced the same digest after a crash. What evidence would prove there was only one write?”

## Access and data

The [documentation server](https://primitivesystems.dev/agents#documentation-mcp) works without an account. Use Streamable HTTP at `https://primitivesystems.dev/mcp`. It receives public queries, example selectors and numerical inputs. Use synthetic examples only. Keep private logs, customer data, file contents and credentials out of documentation queries. The server cannot inspect accounts, run jobs, deploy code, upload files or buy credit.

For a retry investigation, the skill can reason about sanitized evidence already shared with your AI client. It does not send that evidence to Primitive. These bundled instructions contain no executable downloads. Separate [standalone skills](https://github.com/primitivesystemsdev/examples/tree/main/skills) include optional local verification steps.

The [MIT license](LICENSE) covers the four manifests and two bundled skill files only. The icon, trademarks, SDK, CLI and hosted service are excluded.

[Agentic Commerce Inc.](https://primitivesystems.dev/terms) operates [Primitive Systems](https://primitivesystems.dev/agents) and publishes these files through [primitivesystemsdev on GitHub](https://github.com/primitivesystemsdev/examples).

[Installation](https://github.com/primitivesystemsdev/examples/blob/main/docs/plugins.md) · [Walkthrough](https://github.com/primitivesystemsdev/examples/blob/main/docs/mcp.md) · [Tool privacy](https://github.com/primitivesystemsdev/examples/blob/main/docs/documentation-privacy.md) · [Service privacy](https://primitivesystems.dev/privacy) · [Terms](https://primitivesystems.dev/terms) · [Support](https://primitivesystems.dev/support)
