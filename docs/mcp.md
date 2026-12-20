# Estimate TypeScript background job costs from a terminal

A Next.js route submits 300 background exports. Each export runs for 600 seconds. Thirty exports also need a 20-second retry. How much will that cost, and what balance must be available to start one job?

**The estimate is $18.18 before credits and tax. One submission needs $0.132 available.** The reservation covers the worst case while the job is running. Only billed time consumes credit.

## Discover the docs endpoint

Start with the homepage. Its HTTP Link header points to the [AI Catalog](https://primitivesystems.dev/.well-known/ai-catalog.json). The [ARD alias](https://primitivesystems.dev/.well-known/ard.json) serves the same six entries. They describe the [MCP server card](https://primitivesystems.dev/.well-known/mcp/server-card.json), two skills, the Jobs API, the public MPP offer and the documentation plugin.

With Node 24.20 or later on the 24.x line, run this from any directory. It makes one HEAD request and two GETs to fixed public paths. It checks that the catalog and server card agree on the digest, version and expected endpoint. The digest detects a mismatch between files from the same publisher. You still need to decide whether you trust the publisher.

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import { hash } from 'node:crypto'

const origin = 'https://primitivesystems.dev'
const read = async (path, method = 'GET') => {
  const response = await fetch(origin + path, {
    method, credentials: 'omit', redirect: 'error',
    headers: { dnt: '1', 'sec-gpc': '1' }, signal: AbortSignal.timeout(12000)
  })
  assert.equal(response.status, 200)
  return response
}
const home = await read('/', 'HEAD')
assert(home.headers.get('link')?.includes('</.well-known/ai-catalog.json>; rel="ai-catalog"'))
const catalog = await (await read('/.well-known/ai-catalog.json')).json()
const path = '/.well-known/mcp/server-card.json'
const entry = catalog.entries.find(item => item.url === origin + path)
assert.equal(entry?.type, 'application/mcp-server-card+json')
const bytes = await (await read(path)).bytes()
assert.equal('sha256:' + hash('sha256', bytes), entry.digest)
const card = JSON.parse(new TextDecoder().decode(bytes))
assert.equal(card.version, entry.version)
assert.deepEqual(card.remotes, [{ type: 'streamable-http', url: origin + '/mcp' }])
console.log({ entries: catalog.entries.length, docs: card.remotes[0].url })
JS
```

Expect six entries and `https://primitivesystems.dev/mcp`. Use that read-only endpoint to ask about limits or estimate costs. The [Jobs API contract](https://primitivesystems.dev/openapi.json) describes how to submit work separately. To inspect refill availability, use GET on the [MPP offer](https://primitivesystems.dev/mpp/credits). A project key cannot approve a purchase. An eligible US business workspace owner must approve the exact total including applicable tax.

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

## Can 300 exports finish overnight?

**No. One project would take at least 50 hours and 10 minutes for this batch.** It needs 180,600 seconds of work (300 × 600 + 30 × 20). The extra 40 seconds billed for each short retry affect the price. They add no execution time. A 24-hour deadline requires at least three active slots (180,600 ÷ 86,400, rounded up). Queueing, startup, retry delays and finalization can extend delivery.

The [hosted limits](https://primitivesystems.dev/limits) allow one active attempt per project and two across the service. A project can have ten unfinished runs, a workspace 20 and the service 100. Running jobs count toward those limits. Keep a durable list of pending exports in your app and submit more as earlier ones finish. If every file must arrive tomorrow, use a worker with enough measured parallel capacity or reduce the work first.

Check `oneProject` in the output above. The example verifies the hosted figures with `fetch` on `/limits`. If `jobLimitsMatchesGuide` is false, the structured tool response differs or omits a limit. Plan against the hosted guide and confirm the effective limits for your project before committing to a deadline. This is an estimate. No jobs were launched.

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
