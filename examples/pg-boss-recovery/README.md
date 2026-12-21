# A pg-boss job retried. Did it buy two labels?

A pg-boss worker sends a request to buy a shipping label. The connection drops before the reply. Should the next worker send the request again?

This lab compares a short PostgreSQL write with an HTTP operation whose result lives in a different database. It uses real pg-boss delivery and retry behaviour, synthetic shipments and a local carrier.

A database transaction can protect a local row. It cannot undo a purchase. This lab checks what survives a thrown handler, a query that outlasts its job and a missing HTTP reply.

## Run it

From this directory, with Docker, a recent Docker Compose v2 or later and a POSIX shell, run

```sh
./run.sh
```

The first build needs the pinned Node and PostgreSQL images and npm packages. The lab runs on an internal Docker network with no published ports. It creates a fresh Compose project and removes its containers, project images, volumes and network on exit. No account, API key or existing database is needed.

Allow about 30 seconds after the build. The command prints a JSON report and exits nonzero on an assertion failure. To save just the report, use `./run.sh > result.json`.

## Compare a rollback with a lost reply

| Check | Local write | External label |
| --- | --- | --- |
| Injected failure | Throw after the INSERT | Commit the label in SQLite, close the writer, drop the HTTP reply and abandon the queue attempt |
| Evidence before retry | The next transaction sees zero earlier rows | The carrier has a label while the job is active and the application has no label ID |
| Recovery | pg-boss retries the transaction | A fresh application lease holder looks up the original receipt |
| Expected result | Two attempts, one committed row, completed job | Two attempts, one POST, one lookup, one confirmed local receipt |

The lab then queues the same shipment under a **different job ID**. Both jobs complete with the same label. The second reads the saved receipt without contacting the carrier. Counting completed jobs would overcount labels.

A separate shipment loses its lease **before** submission. An authoritative lookup miss allows one POST with the original operation key. The lab also checks that altered input is rejected, a mismatched receipt cannot be saved and the old worker cannot settle the newer attempt or overwrite its result.

## What if the handler outlives its job?

In [pg-boss #1058](https://github.com/timgit/pg-boss/issues/1058), a statement issued after expiration could commit even though the job failed. The [12.43.0 fix](https://github.com/timgit/pg-boss/releases/tag/12.43.0) rejects new statements once rollback starts.

[The expiry test](lab.mjs) gives a job one second and starts a two-second query. It deliberately attempts another write after cancellation. Expect a failed job, `Transaction is already settled` and zero rows. In application code, stop work when `job.signal` aborts.

## Choose the smallest solution

**If the effect belongs in the same database**, use [pg-boss transactional workers](https://pgboss.io/api/workers) for short jobs. The [databaseOnly example](lab.mjs) writes through the supplied `tx.executeSql`. pg-boss commits that write with job completion and rolls both back on a throw. A separate pool query or HTTP call is outside that transaction. Two jobs for the same request still have separate transactions. Use a unique business key and validate the stored input before reusing an earlier result.

Use the built-in pool or an adapter implementing `beginTransaction`. Allow a connection for every active transactional handler plus room for fetching, failure handling and maintenance. A batch has one outcome, so `perJobResults` cannot be combined with `transactional`.

**If the effect belongs to another system**, start with the [receipt operations](receipts.mjs). A normal worker can call them as follows.

```js
await boss.work("labels", async ([job]) => {
  const claim = await reserve(pool, job.data);
  return resolveLabel(pool, job.data, claim, job.signal);
});
```

- [Identify the operation](operation.mjs) by action version, tenant and shipment. Bind a fingerprint of the exact input to that key. A retry preserves the key. Changing the weight requires a deliberate new business operation.
- Claim or reclaim the receipt row in a short statement. PostgreSQL's clock sets the lease. A generation number identifies its owner. Keep HTTP outside the transaction.
- Return a saved label immediately. For an expired pending operation, look up the receipt before considering another submission. Confirm the matching key and digest with an update conditional on the current, unexpired generation.
- Require the provider to enforce the same identity atomically. The [carrier fixture](carrier.mjs) stores the label and key together. A repeated POST returns the original label and a conflicting payload returns HTTP 409.

## What the clocks mean

[pg-boss 12.43.0](https://github.com/timgit/pg-boss/releases/tag/12.43.0) runs here on PostgreSQL 17.12 and Node 24.20.0. The harness manually [fetches and touches](https://pgboss.io/api/jobs) the first label job once, then stops heartbeating. It waits for a real heartbeat timeout before registering a replacement worker. Pass the fetched job, including `retryCount`, to `touch` and `complete`. A bare ID can affect the newer attempt. A normal `work()` worker handles configured heartbeats automatically.

The [queue heartbeat](https://pgboss.io/api/queues) is 10 seconds, the job expiration is 60 seconds and the monitor and supervisor intervals are one second. The independent application lease lasts five seconds. A missed heartbeat concerns worker liveness. Lease expiry permits another claimant. Neither establishes what the carrier did.

One local run observed 527 ms from sending the database job through observing completion, including polling and the forced retry. It observed 10,639 ms from the last heartbeat to detecting retry eligibility. These measure different events with deliberately chosen timers. They say nothing about hosted latency or throughput.

## Limits

This is a failure fixture. It abandons a claim in a running process and drops a real HTTP reply. It does not kill a machine or simulate a provider outage. The test-only audit endpoint, synthetic tenant IDs and unauthenticated carrier belong only on the isolated lab network.

For production, authenticate ownership, retain both sides' keys beyond the retry window and choose backoff long enough for busy leases. The lab uses one immediate retry because the missed heartbeat outlasts the lease. A lease cannot stop an old HTTP request already in flight. If lookup is inconclusive or the provider cannot guarantee durable deduplication, leave the operation pending for reconciliation. A local receipt alone cannot prevent a second external effect.
