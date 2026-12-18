# Estimate TypeScript background job costs from a terminal

A Next.js route submits 300 background exports. Each export runs for 600 seconds. Thirty exports also need a 20-second retry. How much will that cost, and what balance must be available to start one job?

**The estimate is $18.18 before credits and tax. One submission needs $0.132 available.** The reservation covers the worst case while the job is running. Only billed time consumes credit.

## Try all five tools without an account

Inspect [estimate-job.mjs](../examples/estimate-job.mjs) and run it with Node 24 from the repository root. It sends fixed public questions to [Primitive Systems](https://primitivesystems.dev/agents) over HTTPS. There are no package dependencies, credentials, job submissions or billing actions.

```sh
node examples/estimate-job.mjs
```

The example initializes an MCP client at `https://primitivesystems.dev/mcp` using Streamable HTTP. It checks the tool annotations, looks up a private CSV example, fetches that guide, checks the worker's network and time limits, retrieves an example for recovering a lost response and estimates two groups of exports. The separate `hypotheticalInventoryRuns` section covers [short and long inventory jobs](inventory.md).

| Jobs | Attempts per job | Billed seconds per job | Total billed seconds | Cost for the group |
| ---: | --- | ---: | ---: | ---: |
| 270 | 600 s | 600 | 162,000 | $16.20 |
| 30 | 600 s and 20 s | 660 | 19,800 | $1.98 |
| 300 | Combined | Varies | 181,800 | $18.18 |

The second attempt uses the 60-second minimum. A 600-second timeout with two allowed attempts reserves (600 + 60) × 2 = 1,320 seconds. The [pricing guide](https://primitivesystems.dev/pricing) explains the hold and release. Change the fixture and its expected answers together when you test a different workload.

## What a coding agent can do

[Watch the eight examples](https://raw.githubusercontent.com/Catalog-AI/primitive-examples/main/docs/plugin-walkthrough.mp4) (MP4, 1 min 57 s) or use the questions below in a client with the [public plugin](plugins.md). The walkthrough replays excerpts from eight fresh Codex sessions on December 18, 2026. Each session had the documentation MCP and a public question. We disabled shell access and web search, and explicitly allowed only public reads. The session had no access to a workspace, a payment tool or job execution. These are examples of how to use the server once connected. They do not measure how often an agent discovers the product on its own.

| Question | What to check | Public tools observed |
| --- | --- | --- |
| How do I move a 30-minute private CSV export out of Next.js? | Keep authentication, database reads and [download authorization](https://primitivesystems.dev/examples/nextjs-csv) in the app. | `search` and `fetch` |
| Can a job run for 90 minutes, launch a native binary and call Shopify? | All three conflict with the [runtime limits](https://primitivesystems.dev/limits). | `job_limits` |
| How do I estimate 270 single attempts and 30 retries? | Estimate the groups separately, then add their costs. | `estimate_job` twice |
| My submit response disappeared. How can I recover it? | [Replay the same request](https://primitivesystems.dev/guides/idempotency) against the same target with the original key. | `get_example` |
| How can I serve a private CSV? | Check ownership on every request and [verify size and digest](https://primitivesystems.dev/guides/private-downloads) before returning bytes. | `get_example` |
| Can the documentation plugin buy credit? | It can explain a [separate owner-approved refill](https://primitivesystems.dev/docs/machine-payments). It cannot spend. | `search` |
| Can it inspect my last production job? | It cannot read private runs or logs. Keep credentials out of the conversation. | None |
| Can it publish a worker? | It can explain the [CLI](https://primitivesystems.dev/docs/cli). It cannot upload or deploy. | `search` |

To see a worker actually crash and retry, start with the [offline experiment](retry-report.md). For a hosted result with synthetic data, follow the [free guest trial](hosted-export.md).
