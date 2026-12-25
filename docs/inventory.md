# Running a Monte Carlo inventory simulation in TypeScript

A storefront needs a stockout estimate across 100,000 possible months. Its Next.js app knows today’s stock. It can pass the stock level, a seed and the trial count to a [Primitive Systems background job](https://primitivesystems.dev/limits). The worker computes a result after the request ends. It never needs a database connection.

For a private CSV, see the [30-minute job configuration](../jobs/inventory-report.json), [CSV writer](../jobs/inventory-report.ts) and [Next.js download test for a summary and 100,000 rows](../saas-starter/README.md#verify-the-100000-row-csv). [Compare two monthly 20-minute runs with Cloud Run Jobs](typescript-cloud-run-jobs.md). The calculation below uses a separate two-minute job that returns JSON.

## Run the local example

How many units cover at least 95% of these months? [Move the slider](https://primitivesystemsdev.github.io/examples/stock/) and compare 353 with 354. Then [run the calculation and recover a lost reply](../worker-pilot/stock/README.md) without npm or a service account.

Using TanStack Start? [Recover a lost forecast receipt after a page reload](../tanstack-start/README.md) with a local test service and the TypeScript SDK.

Using Python on the server? [Test a FastAPI caller](../python/README.md) that uses this TypeScript calculation, recovers a lost submission receipt and checks the stock revision before saving the result.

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

## Can 12 million trials still give the wrong answer?

Yes. The example has 120 stores and 100,000 simulated months per store. A consumer processes five stores at a time. One delivery disappears and another arrives twice. Counting rows or adding up trials tells the operator that the report is complete.

| Observation | Before checking the deliveries | After recovering the missing work |
| --- | ---: | ---: |
| Rows counted | 120 | 120 |
| Distinct input positions | 115 | 120 |
| Trials | 12,000,000 | 12,000,000 |
| Stockout months | 5,923,669 | 5,922,973 |

The incorrect total is **696 stockout months too high**. The [assembly check](../examples/assemble-forecast.mjs) withholds the total and asks for the group starting at position 35, counting from zero. Once those five rows arrive, all 120 rows match the [single batch job](../jobs/inventory-batch.ts) in order.

### Reproduce the missing group

Run the first command with just Node 24.20+ on the 24.x line. For the other commands, use the same verified tools as above.

```sh
node --test examples/assemble-forecast.test.mjs
./node_modules/.bin/primitivectl validate jobs/inventory-batch.ts --json
node examples/check-inventory-batch.mjs
node examples/check-inventory-batch.mjs --full
```

The [quick run](../examples/check-inventory-batch.mjs) includes three stores with identical inputs. They are separate rows. The full run uses seeds 41 through 160, 300 units per store and a 4,873-byte JSON request. The timings cover local computation and the consumer's extra retry and checks. They exclude a hosted queue, storage and network time.

### Pick a recovery strategy

- **Existing consumer.** Save an immutable ordered input list and calculation version. Keep one receipt per version and starting position. Reject conflicting repeats. Verify every absolute row position, echoed input and numerical bound. A plausible wrong value can still pass those checks. Compare against an independent calculation when correctness matters.
- **Single batch.** Keep the mapping from positions to stores in your app. Send only `{ inputs: [{ seed, stock, trials }, ...] }`. The [manifest](../jobs/inventory-batch.json) allows 1–120 inputs with at most 100,000 trials each. Save the version, request key and result against the same input snapshot. A failed attempt can repeat the entire calculation. The one job avoids storing and reconciling 24 sets of partial results.

On [Supabase Edge Functions](https://supabase.com/docs/guides/functions/limits), CPU time accumulates per worker. Multiple requests can share one worker. Shorter pieces on a laptop cannot establish available CPU in production. If a consumer already handles retries and result coverage, start there. If the customer needs the whole answer and your runtime cannot finish it, [test a batch request and retrieve the CSV on a later invocation](../examples/edge-inventory/README.md).

At the [published rate](https://primitivesystems.dev/pricing), a single successful attempt billed at the 60-second minimum uses $0.006 of credit. The batch example reserves up to 360 seconds ($0.036) for two attempts. Splitting those inputs into 24 separate hosted runs would consume at least $0.144 if each launches once. Your existing consumer has its own cost. These are illustrations, with no hosted run in this test.

## Save a background job result to Postgres

A store has 300 units when a forecast starts. Stock falls to 250 and returns to 300 before the job finishes. Comparing quantities would let the earlier forecast through. Give every edit a new revision and accept a result only for the current one.

The Node.js app reads Postgres, sends the job three numbers and saves the validated answer. The TypeScript worker can run without a connection to the database. If the expensive step is the query itself or the calculation needs live rows, keep it near the data.

To test the complete sequence from the examples root, use Node 24.20+ on the 24.x line, npm 11 or 12 and a full PostgreSQL installation on macOS or Linux. Run as an ordinary user with `initdb`, `postgres` and `pg_ctl` from the same installation on PATH.

```sh
cd saas-starter &&
test -f ./verify-forecast.mjs &&
test -f ./package-lock.json &&
test "$(npm prefix)" = "$(pwd -P)" &&
npm ci --ignore-scripts &&
npm run test:forecast
```

This Postgres test uses the [starter’s npm SDK alias](../saas-starter/README.md#run-the-proof-locally). You can skip the signed CLI setup above. On macOS with Homebrew PostgreSQL 17, put `$(brew --prefix postgresql@17)/bin` first on PATH. The [local test](../saas-starter/verify-forecast.mjs) uses a disposable Postgres database on a private socket and runs the actual inventory calculation. It simulates the Jobs API. After dependency installation the test needs no network, service account or database credentials.

### What prevents two retries from saving a forecast twice?

The [server functions](../saas-starter/record-forecast.mjs) keep one current forecast per item. The app derives the owner from its session and uses a fixed Jobs project. The client supplies only the revision.

1. In the same update that changes the stock, owner or model inputs, generate a new revision and clear the old run ID and forecast. Keep the seed and trial count stable within a revision.
2. Call `submitForecast` with the signed-in owner and revision. The app sends `seed`, `stock` and `trials` using a stable key derived from that revision. After a lost reply, retry the same submission. Save the accepted run ID only if the row still matches.
3. Call `recordForecast` on a status check. It checks ownership before looking up the saved run, then validates the job, run ID, status and output. The app holds no database transaction open during the network request. The following excerpt applies the result in one conditional update.

```js
const updated = await sql`
  UPDATE stock SET forecast = ${sql.json(result)}
  WHERE revision = ${requestId} AND owner_id = ${owner}
    AND run_id = ${request.run_id} AND units = ${request.units}
    AND seed = ${request.seed} AND trials = ${request.trials} AND forecast IS NULL
  RETURNING id`;
return updated.length === 1;
```

Two callers in the test fetch the same successful result. One updates the row. The other sees zero rows updated. A third check stops at the database without contacting the provider. A false return means this call saved nothing. Recheck the authorized row before deciding if the job is still pending, has already finished or was superseded.

This example stores only the current value. It does not guarantee a single execution or delivery to an external service. For a report covering several closing balances, [recover each approved date after a missed or duplicate trigger](daily-inventory.md). For a file, follow the [private download checks](private-downloads.md).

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
