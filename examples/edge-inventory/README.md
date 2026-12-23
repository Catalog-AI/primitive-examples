# Download a batch forecast from a later Edge Function invocation

A shop owner requests a CSV for up to 120 stores, closes the tab and comes back later. The app keeps the position of each store and its access rights in Postgres. A separate [TypeScript job](../../jobs/inventory-batch.ts) simulates demand using only a seed, starting stock and trial count per position.

If the calculation fits the request, keep it there. [Supabase background tasks](https://supabase.com/docs/guides/functions/background-tasks) can continue after the response, within [worker limits](https://supabase.com/docs/guides/functions/limits). For longer calculations, save the request before sending it elsewhere. [Temporary files](https://supabase.com/docs/guides/functions/ephemeral-storage) can disappear between invocations.

If the calculation fits in SQL, [save the result with Supabase Queues](../supabase-queues/README.md). The SQL example keeps the data in Postgres and needs no separate compute service.

## Try the request cycle offline

From the repository root on Node 24.20, run

```sh
node --test examples/edge-inventory/report.test.mjs
```

Expect five passing tests. [The fixture](report.test.mjs) uses Web requests and responses, a mock database client and a simulated Jobs API with [recorded results](../assemble-forecast.test.mjs). It needs no install, account or network. This checks the handler on Node. It doesn't run Deno, Supabase, SQL or a hosted calculation.

Two simultaneous POSTs consume one approval. A fresh handler reads the saved run and returns this private CSV once the result is available.

```csv
position,stock,trials,stockouts,total_shortfall
0,300,100000,49415,1319085
1,300,100000,49423,1324626
```

## Adapt an authenticated function

Review [schema.sql](schema.sql) for a new table. Your trusted backend issues approvals. The Edge Function uses the server-only client to claim an approval and save the returned run ID. That client bypasses row-level security, so [the handler](report.mjs) filters **every** read and write by the verified user ID, export ID and revocation flag. Revoke the row when access ends or the snapshot changes. Never reuse an ID.

In an existing [user-authenticated Supabase function](https://supabase.com/docs/guides/functions/auth), keep JWT verification on. Preserve these relative paths under `supabase/functions/_shared/`.

- `examples/edge-inventory/report.mjs`
- `examples/assemble-forecast.mjs`
- `jobs/inventory-batch.json`

```js
import { withSupabase } from "npm:@supabase/server@1";
import { createInventoryHandler } from "../_shared/examples/edge-inventory/report.mjs";

// In the function's index.ts, only after approval to use a real development project.
export default {
  fetch: createInventoryHandler(withSupabase, {
    send: fetch,
    readToken: Deno.env.get("INVENTORY_JOBS_READ"),
    submitToken: Deno.env.get("INVENTORY_JOBS_SUBMIT"),
  }),
};
```

This wiring uses real requests. A submission can consume credit. Use a prepaid development project. This example stops before submission if the estimate or workspace shows a zero rate. Keep both project credentials in server secrets. Use only `read` for download and exactly `read,run` for submission. The handler contacts `https://primitivesystems.dev` with fresh headers and rejects redirects. Keep your app’s existing browser protections.

1. For real execution, separately review and activate the [batch job](../../docs/inventory.md#reproduce-the-missing-group) in a development project. Creation selects the active version by name. Stop if it could change during submission.
2. On approval, store the authenticated owner UUID and ordered `inputs` array. Keep the reviewed workspace, project, version and bundle digest with it. Set an approved credit ceiling in micro-USD, a short expiry and a fresh `permit_id` UUID. The example checks the estimate and both budgets. The simulated maximum hold is 360 seconds at 100 micro-USD per second, or $0.036. Check current pricing before approving.
3. POST to the function with `?id=<export UUID>`. The body is ignored. The Idempotency-Key uses the export UUID. Expect `202` after the run ID is saved. GET the same URL later. A `202` means check again later. A `200` returns the CSV after checking every position and rechecking access. These checks can catch omissions and impossible counts. They cannot prove the arithmetic.
4. Stop on `404` for denied access, `410` for expired content or `503` for a failed check. A `409` needs review. Check the saved attempt, receipt and run state. GET never starts work.

A lost reply leaves the permit consumed. Never infer acceptance from a similar run. Only if a first execution is still approved and the original key is still retained may the trusted backend issue a fresh permit on the same unresolved row. Check that the prior attempt has stopped sending first. Repeat the original request with the same ID and scope. A new ID or a replay can incur another charge. Retrieve the result before retention expires.
