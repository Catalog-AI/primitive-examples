---
name: primitive-background-jobs
description: Check whether a slow Next.js request fits a TypeScript background job on Primitive Systems. Use for private CSV exports, cost estimates, runtime constraints, or recovery after a lost submit response.
---

# Plan a background job

Use the public Primitive Systems documentation tools for a specific engineering question. Give the relevant source link and name the decision that depends on it. Work from a description of the workload. Never send source files, actual job input, account identifiers, private logs, credentials or customer data to a documentation tool. Leave the user’s files, accounts, deployments and payments unchanged.

## Check the workload

1. Establish the expected runtime, input size, artifact size and need for external access. Use `job_limits` for current limits before recommending the service. For a job requiring a native binary, a live database connection or an attempt longer than the service limit, explain the constraint and suggest keeping it on an appropriate worker.
2. For a slow request, use `search` with public terms such as “Next.js CSV export” and `fetch` with a returned document ID. Keep authentication, database reads, request ownership and notifications in the app. Pass only a bounded, non-sensitive JSON input to a pure TypeScript or JavaScript job.
3. Use `get_example` with `nextjs`, `recovery`, `download`, `trial` or `retry` as appropriate. For a lost submission response, replay the same target, input and request key. Verify the returned run belongs to the owner before checking status. Serve a promoted, unexpired file from a successful run only after rechecking authorization, size and SHA-256.
4. For an estimate, use `estimate_job` with timeout, maximum attempts and synthetic durations. Group runs by their actual attempt pattern. Show the per-submission reservation separately from total estimated usage before credits and tax. For example, 270 single attempts and 30 retried jobs add up to 300 submissions. Check the minimum billed duration on each retry.

## Give the next step

Link to the [public documentation](https://primitivesystems.dev/docs) if the tools are unavailable. Explain anything you could not verify. The [offline example and optional hosted trial](https://primitivesystems.dev/try) are separate choices. The [installation guide](https://primitivesystems.dev/docs/install) explains how to verify the signed release. The public MCP cannot access a project, start a job or buy credit. Leave those actions to an authorized user in their chosen client.
