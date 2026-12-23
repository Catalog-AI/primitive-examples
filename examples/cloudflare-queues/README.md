# Resume an inventory report with Cloudflare Queues and D1

A store has 300 units on hand. How often does demand exceed stock across 100,000 simulated months? Each delivery computes at most 25,000 months. If the consumer saves the first chunk but fails to send the next message, the retry starts at month 25,001.

Run from the repository root with Node 24.20+ on the 24.x line and npm 11.

```sh
cd examples/cloudflare-queues
npm ci --ignore-scripts --no-fund --no-audit
npm test
```

The install downloads Miniflare and its platform binary. The tests run the [consumer](worker.mjs) in local workerd with Queues and D1. No deployment, account or key is needed. All outbound requests use a test handler.

Expect five passing tests. The first records starting cursors `0, 25000, 50000, 75000` across four deliveries. The second delivery retries the same message. A duplicate after completion leaves one result visible to its owner.

```json
{"stock":300,"trials":100000,"stockouts":49415,"totalShortfall":1319085}
```

## Choose a work budget

Cloudflare documents a [default 30 seconds of consumer CPU time and a 15-minute wall limit](https://developers.cloudflare.com/queues/platform/limits/). Measure a representative batch before splitting it. If it fits, one delivery saves extra queue operations and D1 writes. The sample uses a deliberate chunk size and a failed send to test recovery. It does not measure a CPU timeout.

With [at-least-once delivery](https://developers.cloudflare.com/queues/reference/delivery-guarantees/), two consumers can read the same checkpoint. The update compares the saved trial count and phase, so only one writer advances the random seed and totals. That writer awaits the continuation before acknowledging. If CPU runs out before the update, the retry repeats the same chunk. Reduce the chunk size if one chunk alone exceeds the budget.

## Connect your producer

Use [schema.sql](schema.sql) in a private D1 database bound as `DB`. Bind `REPORTS` to the queue this Worker consumes. In an authenticated handler, save a new immutable revision before enqueueing its ID. Derive `owner` from the session. Keep the ID for recovery if sending fails.

```js
const id = crypto.randomUUID().replaceAll("-", "");
await env.DB.prepare("INSERT INTO reports(id, owner, stock) VALUES(?, ?, ?)")
  .bind(id, owner, 300).run();
await env.REPORTS.send({ id });
```

For an existing revision, resend just `{ id }`. Reconcile unsent rows if the producer stops between those calls. To read the result, call `readReport(env.DB, owner, id)` from [worker.mjs](worker.mjs) after checking current access. Mark a replaced or withdrawn row `revoked`. Never recycle its ID or edit its inputs in place.

For a real queue, start with one message per batch. Configure [delayed retries](https://developers.cloudflare.com/queues/configuration/batching-retries/) and monitor a [dead letter queue](https://developers.cloudflare.com/queues/configuration/dead-letter-queues/). For example, in your Wrangler configuration use these queue settings.

```json
{
  "queues": {
    "producers": [{ "binding": "REPORTS", "queue": "reports" }],
    "consumers": [{
      "queue": "reports", "max_batch_size": 1, "max_retries": 20,
      "retry_delay": 15, "dead_letter_queue": "reports-review"
    }]
  }
}
```

## Optional hosted calculation

If the calculation needs one uninterrupted attempt, keep Queues for delivery and D1 for authorization and results. [hosted.mjs](hosted.mjs) can send just the stock, seed and trial count to the [inventory job](../../jobs/inventory.ts). This calculation uses synthetic stock and has no network access. The tests simulate all Jobs responses.

Real runs may use credit. Review the [job settings](../../docs/inventory.md), [limits](https://primitivesystems.dev/limits) and [pricing](https://primitivesystems.dev/pricing) before enabling them. Use a dedicated development project with a spending limit, a reviewed active `inventory` version and no deployments during submission. The API selects the active version at submission time. A preflight check cannot lock it.

1. Set `ALLOW_HOSTED` to the string `"true"` and store a development key scoped to `read` and `run` as the Worker secret `PRIMITIVE_API_KEY`.
2. Only after cost approval, have trusted server code also set `workspace`, `project` and `version` to the approved IDs and `approved_until` to a Unix timestamp within the next hour when inserting the row. Leave all four null for the local calculation. Keep these fields out of messages and browser inputs.
3. A submission first claims the row as `unconfirmed`. If a reply is lost, check Runs before doing anything else. Redelivery cannot submit that row again. If the project and version still match, reconcile the verified run ID into the row, set `waiting` and requeue the same ID. Never invent a new ID to recover a receipt.
4. After a validated receipt, each retry checks the saved run once. Pending checks and transient failures share the retry budget. Inspect exhausted messages and stale rows, including expired approvals and missing results. Requeue `waiting` rows to check again. Revocation prevents publication but cannot undo a submitted job.
