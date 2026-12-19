# Privacy for the Primitive Systems documentation tools

Updated December 19, 2026 · Operated by [Agentic Commerce Inc.](https://primitivesystems.dev/terms)

This notice supplements the [Primitive Systems privacy policy](https://primitivesystems.dev/privacy) for the [public documentation connector](https://primitivesystems.dev/agents#documentation-mcp) and the [two bundled skills](../plugins/primitive-systems/). The tools work without an account.

## What your client sends

When your AI client calls `https://primitivesystems.dev/mcp`, it sends the tool arguments and standard connection information, such as your client’s network address. Inputs can include a search phrase, a public guide ID, an example selector or numbers for a compute estimate. We use them to answer the request. These tools cannot read accounts, inspect jobs, make purchases or submit work.

Use public questions and synthetic examples. Keep credentials, private logs, personal information, file contents and job payloads out of requests. The bundled skills are instructions for your AI client. They can work with sanitized evidence you share with that client. They do not upload the evidence to Primitive. The client controls which arguments are sent when it calls a tool.

## Processing and retention

The server runs on AWS in Northern Virginia, US. It processes tool arguments in memory for the request and does not save a query history. Operational logs for the web service are retained for 30 days. The documentation tools do not send queries to our website analytics providers.

When operational measurement is enabled, we retain minute-level aggregate counts of documentation requests, allowlisted tool names, execution and error categories, response-time buckets, fixed example selections and broad intent categories, including searches with no results. Intent labels are computed in memory using fixed local rules (pricing, retries, runtime constraints, examples, deployment, mixed or unknown); only the label is retained. Unknown clients stay unknown. Records contain no query text, arguments, content, client or account identifiers, IP addresses or raw headers. They remain in the existing private AWS operational logs for 30 days, accessible to approved operators. They are not sent to PostHog or RB2B or joined to accounts. These counts describe server requests, not unique people, installations or local skill invocations. Marked tests and probes are kept separate; unmarked activity is not necessarily customer activity.

To exclude an MCP request from these aggregate measurements, configure your client to send `DNT: 1`, `Sec-GPC: 1` or `X-Primitive-Telemetry: off`. Disconnecting the server stops future requests. Measurement can be disabled without changing documentation access.

## Your choices

Your AI client handles your conversations under its own privacy settings. You can review proposed calls where your client supports that, disconnect the server to stop future requests and uninstall the plugin to remove the bundled skills. For questions or privacy requests, [contact Primitive Systems support](https://primitivesystems.dev/support). Leave sensitive data out of your message.
