# Running a Monte Carlo inventory simulation in TypeScript

A storefront needs a stockout estimate across 100,000 possible months. Its Next.js app knows today’s stock. It can pass the stock level, a seed and the trial count to a [Primitive Systems background job](https://primitivesystems.dev/limits). The worker computes a result after the request ends. It never needs a database connection.

For a private CSV, see the [30-minute job configuration](../jobs/inventory-report.json), [CSV writer](../jobs/inventory-report.ts) and [Next.js download test for a summary and 100,000 rows](../saas-starter/README.md#verify-the-100000-row-csv). [Compare two monthly 20-minute runs with Cloud Run Jobs](typescript-cloud-run-jobs.md). The calculation below uses a separate two-minute job that returns JSON.

## Run the local example

Review [the job](../jobs/inventory.ts) and [the test](../examples/check-inventory.mjs). From this repository with Node 24.20+ on the 24.x line, npm 11 and the [verified SDK and CLI](https://primitivesystems.dev/docs/install) installed, run the following offline.

```sh
./node_modules/.bin/primitivectl validate jobs/inventory.ts --json
node examples/check-inventory.mjs
```

The test uses synthetic inputs.

```json
{"seed":41,"stock":300,"trials":100000}
```

The simulation draws 30 integer demands between 0 and 20 units per month, one per day. This deliberately simple model makes the example reproducible. For a real forecast, first fit and validate a demand model for your products.

```json
{"trials":100000,"stockouts":49415,"totalShortfall":1319085}
```

Demand exceeded stock in **49.415%** of the simulated months. The average shortfall across **all** simulated months was **13.19085 units**. The test reruns the same seed, checks that 600 units cover the maximum demand, rejects excessive trial counts and verifies cancellation. This local check uses no hosted credit.

## What would a longer simulation cost?

Run `node examples/estimate-job.mjs` to ask the [public documentation MCP](mcp.md) for both examples. This read-only command needs Node 24 and internet access. It sends synthetic values and does not submit a job.

| Scenario | Attempt timeout | Maximum attempts | Time on one launch | Temporary hold | Usage before tax or credits |
| --- | ---: | ---: | ---: | ---: | ---: |
| Published job, hypothetical short run | 120 s | 2 | 1 s | $0.036 | $0.006 |
| Larger job with a longer timeout | 1,800 s | 2 | 1,500 s | $0.372 | $0.150 |

These are illustrative durations. The [published job](../jobs/inventory.json) has a two-minute timeout. A 25-minute workload needs a different configuration. The [usage rate](https://primitivesystems.dev/pricing) is $0.0001 per second with a 60-second minimum per launch. A larger run reserves (1,800 + 60) × 2 = 3,720 seconds. One launch lasting 1,500 billable seconds consumes only 1,500 of them. Include launch time when estimating.

## When to keep another runtime

If the model requires a GPU, a native package, external data at each step or a single attempt longer than one hour, choose a runtime that supports it. For a bounded simulation, keep authenticated reads and owner checks in the app. Pass at most 256 KiB of non-sensitive JSON. Store a stable request key before submission and reuse it with the identical input if a response is lost.

[Compare a TypeScript model with Modal Functions](https://primitivesystems.dev/blog/primitive-vs-modal-functions) · [Read the local experiment for a Supabase app](https://primitivesystems.dev/blog/primitive-vs-supabase-edge-functions) · [Recover a lost response](https://primitivesystems.dev/guides/idempotency)
