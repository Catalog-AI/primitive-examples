# How can I resume a price audit that exceeds 256 KiB?

Check the **two full files** for ambiguous rows first. Pair every SKU in feed order, including unchanged prices. Split those pairs by the exact number of UTF-8 bytes in each JSON request. Keep the part number and run ID in your application. On a restart, pick up the first unverified part.

For a one-time spreadsheet, [save the local CSV](price-audit.md). It already contains the answer. The [server example](../examples/price-batch.mjs) is for an app that also needs a record of each background export and one private report that survives a restart. It needs both source files in memory. It does not increase the [service limits](https://primitivesystems.dev/limits).

## Preview the work without an account

Use Node 24.20 or later on the 24.x line from a checkout on macOS or Linux.

```sh
node examples/price-audit.mjs --demo --plan-batch
node --test examples/price-batch.test.mjs
```

The demo reports three products and one 153-byte request. The tests generate two 50,000-row files, lose the first submission response and the first export acknowledgement, and reopen a temporary SQLite database twice. They run the [actual job](../jobs/prepared-prices.mjs) in memory with simulated Jobs responses. They require no key, install or network.

| Synthetic example | Result |
| --- | ---: |
| Source wrapped as JSON | 6,388,986 bytes |
| SKU and price data for one oversized request | 1,700,100 bytes |
| Requests after matching all pairs | 7 |
| Largest request | 262,118 bytes |
| Differences | 2,500 |
| Combined report with one header | 52,557 bytes |

Use your own stable snapshots for one currency and market.

```sh
node examples/price-audit.mjs --catalog catalog.csv --feed offers.tsv --currency USD --plan-batch
```

This prints counts, sizes and digests. It saves no part files and sends nothing. The `job` field describes one request. `batch` describes the full plan. If any row needs review, run again without `--plan-batch` and inspect [review.csv](price-audit.md) locally. A repeated SKU in the last row can invalidate the first row.

## How much would the example reserve?

At the [listed rate](https://primitivesystems.dev/pricing) of $0.0001 per second, seven launched attempts cost at least $0.042. One extra launch increases that floor to $0.048. With the [30-second, two-attempt settings](../jobs/prepared-prices.json), each request can reserve up to $0.018. The seven estimates add up to $0.126. Only one part is outstanding at a time in this example. Check the live estimate, credit balance and capacity for your project. Neither the preview nor the tests use credits.

## Keep the decision on the server

1. Use a dedicated project and [review the standalone job](browser-prices.md). Use the exact `prepared-prices.mjs` and its matching manifest. Deploy separately. Keep that version active throughout. Restrict your app's project key to the necessary read and run scopes. Keep it out of browser code.
2. Call `setupBatches(db)` on a private Node SQLite connection. The shop record, authenticated owner, project, environment and approved version come from trusted server state. The sample assumes one owner per shop. Recheck membership on every operation in a team app.
3. Run `const plan = planPrices(source)` with `{ catalog, feed, currency }`. Review `plan.review`, the destination and the estimated total with the owner. Only the matched SKUs, currency and integer prices would leave your app. Even those can be commercially sensitive. Keep private or regulated data local.
4. When presenting the decision, create a server-side `approvalId` with `crypto.randomUUID()`. Persist it with the proposed amount, destination, digest and immutable snapshot under your own access controls. Only call `approve` after explicit consent. If the reply is lost, reuse the same ID. It recovers only an identical, still-current decision. The SQLite record stores digests and later the accepted files.

```js
// Server-side only. Use the values from the saved approval, never form fields.
const batch = plan.approve(db, owner, shop, {
  approvalId,
  approval: approvedDigest,
  workspaceId,
  projectId,
  environment,
  versionId,
  maximumCreditMicroUsd,
});
```

Use separate IDs for a batch and a single report. The database rejects reuse across the two. A new approval supersedes the old one, including a [single-report approval](accept-prices.md). Changing shop ownership withdraws access. Neither action cancels accepted work or deletes stored data. Apply your own retention policy.

## Resume without duplicating earlier work

Read `batchStatus(db, owner, batch)` for the saved count, next part and whether a run is already attached. A missing state means the approval is unavailable. Rebuild the plan from the same snapshot if the process restarts.

| State | One explicit action |
| --- | --- |
| `next` is a number and `waiting` is false | After authorizing this launch, call `await plan.submitPart(db, jobs, owner, batch, next)`. |
| Submission reply lost | Check Runs. Retry only while a first execution is still authorized. Reuse the same project, environment, batch and part so the key and input stay fixed. |
| `waiting` is true | Call `await collectPart(db, jobs, owner, batch, next)`. It returns `"saved"` for a winning save, a run status for unfinished or unsuccessful work, or `null` when unavailable. |
| Run failed, data expired or a check threw | Stop and investigate. No part is automatically replaced or replayed. |
| `next` is null | Call `priceBatchReport(db, owner, batch)`. Serve the verified bytes as a [private attachment](private-downloads.md). Withhold the report on null or error. |

Submission checks the target, active job digest and schema, settings and live estimate against an equal share of the approved amount. A hosted estimate must include a positive credit rate. These checks happen before launch. A version or price can change in between. A mismatched receipt may mean work has already started. Check Runs before considering a new approval.

Collection checks the successful attempt and [export evidence](accept-prices.md), verifies every file, and checks shop access again before saving. The final download checks the part digests, joins in order and checks the whole file against the original local result. This verifies report contents and export receipts. It cannot verify prices on a live storefront.
