# Should a Next.js CSV export stay on the existing worker?

A slow route has two separate problems. The web response needs to finish before the export, and a retry must leave the customer with one result. Moving compute solves the first problem. A durable receipt for the logical export solves the second.

If the existing queue is reliable and duplicate exports are the only issue, **keep the worker and fix the write**. If you need a managed place for a single TypeScript computation with bounded JSON, compare Primitive Systems and Trigger.dev. If the worker needs a private connection or native tools, start with your existing runtime or ECS. Use orchestration when the difficult part is coordinating steps, retries and waits.

## What we tested

[Run the same failed export twice](retry-report.md) on SQLite and PostgreSQL. The first attempt commits and exits with code 42. The second succeeds. Both stores committed one row with the original key and two with a changed key. The output bytes matched in all four cases. A separate [Next.js recovery test](../nextjs/README.md) restarts both processes and tests access as two different users.

## What 300 exports would cost

The comparison below uses a single synthetic workload and published rates checked on December 18, 2026. These are calculated charges for specific components. We did not run this workload on four different cloud providers. A monthly invoice also depends on plans, credits, storage, transfer, networking, observability, tax and operations.

Assume 300 successful 600-second attempts and 30 additional 20-second attempts. Think of 30 failed starts followed by 30 successes already counted in the 300. That gives 330 attempts and 180,600 seconds of work. For the two configurable compute examples, assume 1 vCPU and 2 GB per attempt. An equal time assumption does not establish equal hardware performance. Measure your own processing rate.

| Option | Calculated component | Who runs what |
| --- | --- | --- |
| [PostgreSQL worker](https://www.postgresql.org/docs/current/sql-select.html) | Price 50.17 hours of active compute on the actual host, then include idle capacity and [database activity between jobs](../examples/bullmq-postgres-idle/README.md). There is no universal marginal price. | Your worker claims rows and writes receipts. Keep leases, retries, dead-letter handling, alerts and backups healthy. |
| [ECS on Fargate](https://aws.amazon.com/fargate/pricing/) | **$2.49** for US East (N. Virginia), Linux/x86, 181,800 billed task seconds at $0.000011244 per vCPU-second plus $0.000001235 per GB-second. Adding 15 seconds per task gives **$2.55**. | A lower bound for one task per attempt. Timing starts with image pull and rounds up with a one-minute minimum. You supply the image, queue, dispatch, IAM, private networking, retries, storage and receipt path. Reprice a long-running consumer using its entire uptime. |
| [Trigger.dev](https://trigger.dev/pricing) | **$15.35** for Medium 1x compute at $0.000085 per active second. Add $0.000025 per invocation. Both 300 invocations and 330 separate run starts round to **$15.36** in this scenario. | A managed task runtime. Choose your machine and check your own retry and checkpoint behavior. Measure active execution separately from waiting. Account for monthly plan and included credits. |
| [Primitive Systems](https://primitivesystems.dev/pricing) | **$18.18** at $0.0001 per billed second. Each short attempt counts as 60 seconds. A 600-second timeout with two attempts allowed reserves 1,320 seconds ($0.132) per run. | Runs one bounded TypeScript job with retries and private results. The app reads data, authorizes users and delivers the file. The hold is temporary. Use returned metering to check final usage. |
| [Inngest](https://www.inngest.com/pricing) | One function plus one step per export gives **600 executions before retries**. Add the actual step retries and hosting charges. | Suitable for coordinating durable steps, waits and events. Budget for the server that runs the function and check its [runtime limits](https://www.inngest.com/docs/durable-execution/limits). An execution count alone does not price this CPU work. |

**Check the deadline before choosing on price.** The [hosted schedule](mcp.md#can-300-exports-finish-overnight) allows one active attempt per project. Those 180,600 seconds take at least 50 hours and 10 minutes in one project. For a 24-hour deadline, the absolute minimum is three slots. Measure the worker under load or cut the work per export.

Pass the configured `timeoutSeconds` when estimating a Primitive hold. The default is this example’s 600-second timeout, even if you change the measured launch times. For a 90-second success after a 1,500-second failed launch, `model({ runs: 1, seconds: 90, retries: 1, retrySeconds: 1500, timeoutSeconds: 1800 })` gives a $0.372 hold and a $0.159 charge. The hold must fit both workspace credit and the remaining project budget.

Reproduce the arithmetic offline in Node 24 from the repository root.

```sh
node examples/compare-cost.mjs
node --input-type=module -e 'import { model } from "./examples/compare-cost.mjs"; console.log(model({runs:20,seconds:90,retries:2,retrySeconds:10,timeoutSeconds:300,pullSeconds:12}))'
```

## Check the specific alternative

- [AWS Lambda and a 40-minute calculation](https://primitivesystems.dev/blog/primitive-vs-aws-lambda)
- [A private error report after Google Cloud Run Jobs finishes](https://primitivesystems.dev/blog/primitive-vs-cloud-run-jobs)
- [E2B, Daytona and Vercel Sandbox for customer exports](https://primitivesystems.dev/blog/primitive-vs-agent-sandboxes)
- [A 30-minute request on Vercel Functions](https://primitivesystems.dev/blog/primitive-vs-vercel-functions)
- [A TypeScript inventory simulation and Modal Functions](https://primitivesystems.dev/blog/primitive-vs-modal-functions)
- [Pricing 300 exports with retries](https://primitivesystems.dev/blog/primitive-vs-trigger-inngest-fargate-cost)

[Browse all engineering comparisons](https://primitivesystems.dev/blog) · [Markdown index](https://primitivesystems.dev/blog/llms.txt) · [Full text](https://primitivesystems.dev/blog/llms-full.txt) · [RSS](https://primitivesystems.dev/blog/feed.xml)

## Measure the migration before switching

1. Use an identical, non-sensitive snapshot for both paths. Record its byte count, SHA-256, environment and deployed version. Keep the request key stable when recovering an uncertain submission. Give an intentional new run a new key.
2. Record acceptance, first scheduling, first code execution, completion and the first verified download separately. Compare median and p95 by stage across repeated runs at the same concurrency. Include cold starts. On Primitive, `queueMs` ends at first scheduling and `executionMs` sums measured execution intervals. The two fields do not by themselves measure time to a usable file.
3. Reproduce a lost POST response, a crash after committing, cancellation, bad input, a second user's denied download and a digest mismatch. Count distinct committed records per logical export. Verify that failed, pending and expired outputs stay private.
4. Compare attempts and billable seconds to the delivery ledger. Add engineering time for rollout, rollback, dead letters and on-call support. Keep the current worker if it meets these checks at an acceptable total cost.

A 30-minute job that takes an 80 KiB JSON summary and uses pure JavaScript may fit [Primitive's limits](https://primitivesystems.dev/limits). An export that streams a live database, invokes a native binary, fetches URLs inside the worker or needs a 90-minute attempt needs a different design or runtime. Decide this before buying credit.
