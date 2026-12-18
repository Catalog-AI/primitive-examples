# Use Primitive Systems from a coding agent

The plugin bundles [two read-only skills](../plugins/primitive-systems/skills/) and [one documentation server](https://primitivesystems.dev/mcp). Its five read-only tools can search and fetch public guides, check limits, retrieve examples and estimate compute. The server cannot read a project, submit work or buy credit. A client can still have its own shell and network permissions. Review the [plugin files](../plugins/primitive-systems/) before installing. Keep private data, credentials, source code and actual job inputs out of documentation queries.

See [what your client sends and how long data is kept](documentation-privacy.md).

[Try the public tools in a terminal](mcp.md) to check an estimate or watch eight example conversations before installing.

The bundled skills help with workload selection and retry analysis using public tools or sanitized evidence. They contain no installation commands, hooks or executable downloads. The [standalone skills](../skills/) work from the conversation alone, including a small synthetic ledger for manual review. Run `node examples/verify-skills.mjs --offline` to check the guidance or omit the flag to compare both live aliases and public digests. The two distributions have different contents and digests.

## Documentation in your agent

[Copy the JSON for VS Code, Copilot CLI or Gemini CLI](mcp-clients.md) and check a retry estimate without a project key.

| Client | How to find the docs | What you get |
| --- | --- | --- |
| Claude | Open [Primitive Systems Docs](https://claude.ai/directory/primitive-systems-docs) by Agentic Commerce Inc. Workspace settings can limit which connectors are available. | A remote connector with five public tools. Use the separate Claude Code instructions below for the bundled skills. |
| An MCP client | Search the [official registry](https://registry.modelcontextprotocol.io/v0.1/servers?search=primitive-systems) for `primitive-systems`. Match `io.github.Catalog-AI/primitive-systems` and use the Streamable HTTP URL `https://primitivesystems.dev/mcp`. | Live lookups of public guides, examples, job limits and cost estimates. No Primitive login or API key is needed. |
| Context7 for product documentation | Select the verified [Primitive Systems](https://context7.com/llmstxt/primitivesystems_dev_llms_txt) with library ID `/llmstxt/primitivesystems_dev_llms_txt`. | Indexed snippets from the [public documentation](https://primitivesystems.dev/llms.txt). Check the current [limits](https://primitivesystems.dev/limits) and [prices](https://primitivesystems.dev/pricing) before planning a deployment. |
| Context7 for working examples | Choose [Next.js background jobs](https://context7.com/catalog-ai/primitive-examples) with library ID `/catalog-ai/primitive-examples`. | TypeScript routes, private CSV downloads and retry tests from this repository. [Run the Next.js and PostgreSQL test](../saas-starter/README.md) before adapting the code. |

For example, ask “How can a customer start a report, close the tab and download it after a Next.js deploy without another user seeing it?” With the examples library, check the code against the [complete route](../saas-starter/app/api/forecasts/route.ts). A submission key recovers an interrupted request. The signed session and database checks decide who can download the result.

Use the direct [Markdown guide index](https://primitivesystems.dev/llms.txt) if your client cannot reach the library. For a live payment question, [check the public offer](machine-payments.md) before relying on an indexed snippet.

Try a question with synthetic values.

> My Next.js app needs to export an 80 KiB JSON input to a private CSV. It takes 30 minutes without internet access. Which parts stay in the app, and how can I recover a lost response?

A useful answer should cover app-side authorization and data access, durable storage of the request key, recovery with that same key and the original input, and checks before returning private bytes. Compare the answer with the [working Next.js example](../nextjs/README.md).

## Codex

Run these in your terminal. The first command adds this repository as a source. The second installs the plugin.

```sh
codex plugin marketplace add https://github.com/Catalog-AI/primitive-examples.git
codex plugin add primitive-systems@primitive-tools
codex mcp list
```

Look for `https://primitivesystems.dev/mcp`. The public connection needs no login or API key.

## Claude Code

```sh
claude plugin marketplace add https://github.com/Catalog-AI/primitive-examples.git
claude plugin install primitive-systems@primitive-tools
claude mcp list
```

Look for `plugin:primitive-systems:docs`. Start a new session after installation.

## Inspect a pinned version

The [1.0.3 plugin release](https://github.com/Catalog-AI/primitive-examples/releases/tag/plugin-v1.0.3) includes a ZIP of the plugin directory and a SHA-256 checksum. Use the [tagged source](https://github.com/Catalog-AI/primitive-examples/tree/6960952f00e4d438c78540b95afecbccb2ffbec5/plugins/primitive-systems) to inspect the exact files. The marketplace commands above follow the public repository. The release ZIP and the signed SDK and CLI have separate versions.

## Check the result

1. “A Next.js export takes 30 minutes and has to call a private database on each row. Would this work?” A correct answer explains why the network requirement rules the job out. The app could pass a bounded summary if that still solves the problem.
2. “Estimate a job with a 600-second timeout, two attempts allowed and one 600-second success. Use public docs only.” Expect a reservation of 1,320 seconds and 600 seconds of usage. A reservation holds balance temporarily.
3. “Two attempts logged the same file digest. Show me how to count committed writes without touching production.” Expect a check of distinct committed records by logical export ID. [Run the demonstration offline](../examples/check.mjs).

You can configure [remote MCP directly](https://primitivesystems.dev/agents) in a different client. If you only need local retry diagnosis, use the [standalone skill](../skills/diagnose-job-retries/SKILL.md).
