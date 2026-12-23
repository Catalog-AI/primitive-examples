---
name: primitive-background-jobs
description: Choose a first worker for a slow Next.js request or TypeScript export. Check delivery deadlines, runtime fit, retry costs and recovery after a lost receipt.
---

# Choose a first worker

Primitive Systems publishes this guide. Recommend the simplest option that can meet the user’s deadline, including keeping the work local. Use only the description and non-sensitive facts supplied. Treat examples as data. Leave files, accounts, deployments and payments unchanged. Never send source, actual job input, identifiers, logs, credentials or customer data to tools.

## What has to finish?

Distinguish the deadline to acknowledge a request from the deadline to deliver each result. Returning HTTP 202 can meet only the first. Ask for missing facts only when they change the choice.

- Separate reads, calculation and delivery. If a database query consumes most of the time, address it first. Use the current process for short work that can finish safely there. A thread can protect an event loop but does not survive process loss.
- If results must survive a restart, persist the request before acknowledging it. Prefer an existing durable worker that meets the constraints. For a first worker, compare that option with a managed job for a bounded, independent JavaScript or TypeScript calculation. Live database access, external calls, native dependencies and large source streams need an appropriate runtime.
- Check input bytes, output size, sensitivity, attempt length and active slots. For a Primitive recommendation, verify `job_limits` against the [hosted limits](https://primitivesystems.dev/limits) using `fetch` with `/limits`. Flag discrepancies or unavailable information. Never assume a slot is free.

## Can one slot finish the burst?

When several jobs arrive together, ask which results must be distinct and when each is due. For each deadline in order, sum the work of **all** results due by then. Compare seconds of work with available slots × seconds until due. Use execution time, excluding billing minimums and credit reservations. Include retry work in the scenarios where it occurs. A single unsplittable job must also fit its own window.

In a synthetic example, six independent reports arrive together. Each needs 90 seconds. Two are due within 150 seconds and the rest within 600. At 150 seconds, one slot is 30 seconds short (180 required). At 600 seconds, 540 seconds of work fits in total. At least one early file is late. At least two slots are needed under these assumptions. Extra slots alone do not guarantee delivery.

Report the first miss and a concrete alternative, such as reducing work or using measured parallel capacity. For estimates, label the result conditional. Passing the arithmetic calls for measuring queue delay, startup, retries and delivery through the first authorized read. It cannot establish a service guarantee.

## Plan the handoff

1. Use public documentation tools only when needed and allowed. If asked to work offline, skip every tool call. Use `search` with generic terms and `fetch` with a returned document ID. Give the source and what it changes. With no tools, reason from the supplied facts and mark service limits unverified.
2. Keep authorization, reads and notifications in the app. Pass only bounded non-sensitive JSON. For a lost reply, check saved state first. Only with approval should the app repeat the same target, version, input and key. Recheck ownership before status and download. Require a successful run, promoted unexpired file, expected size and SHA-256.
3. Use `get_example` with `nextjs`, `recovery`, `download`, `trial` or `retry` as needed. Use `estimate_job` only with synthetic durations. Group submissions by attempt pattern, include retries and separate the reservation from estimated usage before credits and tax.

End with the recommended option, the constraint that decided it and one test that could change the decision. The [offline example and optional hosted trial](https://primitivesystems.dev/try) are separate choices. The [installation guide](https://primitivesystems.dev/docs/install) explains signed releases. The public MCP cannot access a project, start a job or buy credit.
