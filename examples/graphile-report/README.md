# Can a Graphile Worker job key stop an older report from winning?

A pending job can be replaced. A worker that has already locked the job can still finish. In this example **all eleven tasks succeed**, the queue drains, and one report displays 33 cents when the customer expects 111.

## Run it

Use a local Docker engine, a recent Docker Compose v2 and a POSIX shell. From this directory run

```sh
./run.sh
```

The first build downloads the pinned images and npm dependencies. The [runner](run.sh) starts PostgreSQL 17.12 with no external network or published ports. The Node process shares its loopback interface and uses a disposable login without superuser rights. The script removes its containers, local Compose image and database volume on exit. It needs no app credentials, access to another database or Primitive account.

[reproduce.mjs](reproduce.mjs) uses Node 24.20.0, `graphile-worker@0.18.1` and `pg@8.23.1`. The two workers share one process. Promise barriers force the order without holding an application transaction open. The assertions check the job events, the queue and nine rows in the application table. A failed check or a 30-second script timeout exits nonzero.

## Three ways to lose a report

For pending work, [Graphile Worker’s default `replace` mode](https://worker.graphile.org/docs/job-key) can update the existing job. We enqueue two requests before starting the runner. Both use report number 7 and object payloads.

| How we form the key | Tenant A | Tenant B |
| --- | ---: | ---: |
| Same key for both tenants | No result | 57 cents |
| Separate key per tenant and report | 33 cents | 57 cents |

The first request was replaced before any worker ran. No worker wrote to the wrong tenant. Graphile Worker 0.18.1 checks the key across tasks and named queues in one worker schema. Include the task, tenant and report in the key. For string IDs use an unambiguous encoding such as `JSON.stringify(["render", tenantId, reportId])` and stay within 512 characters. This lab uses fixed identifiers.

A **delayed producer** can still replace a newer snapshot for the same tenant. Read revision 1, pause, then edit the report and enqueue revision 2. Now enqueue the saved revision 1 before either job starts. Both cases below use the revision check at publication.

| Pending job key | Tasks that run | Last total |
| --- | --- | ---: |
| Task, tenant and report | Revision 1 discards its stale result | No result |
| Also include source revision | Revision 1 discards its result and revision 2 publishes | 111 cents |

For immutable snapshots that can arrive out of order, include the source revision in the key and keep the write check. This can run more work. To coalesce edits instead, enqueue an identifier and read current state in the worker, then guard the write using the revision you read.

For active work, the two snapshots use the **same tenant and report**. One worker locks revision 1 with three units priced at 11 cents. Our edit raises the price to 37 cents and advances the revision together. We enqueue a replacement with the same key. Two available slots and no named queue let revision 2 finish first. We then release the older task.

| What the worker checks at write time | Revision 2 writes | Revision 1 writes | Last total |
| --- | ---: | ---: | ---: |
| Tenant and report | 1 | 1 | 33 cents |
| Tenant, report and source revision | 1 | 0 | 111 cents |

The JSON shows `[revision, affectedRows]` for each write. The `pendingWrites` entries are sorted by revision. Thirteen committed job submissions across seven cases produce eleven successful tasks. The guarded task treats its known obsolete result as a successful discard.

## Can an edit survive without its job?

When the source and queue share PostgreSQL, save the edit and schedule its report in one statement. The [editAndSchedule function](reproduce.mjs) passes only the row returned by the update to [Graphile Worker’s SQL API](https://worker.graphile.org/docs/sql-add-job). It checks the expected revision in the update. A writer with an old copy cannot schedule another result for that edit.

| What a second connection sees before workers start | Revision | Price in cents | Pending jobs for this report |
| --- | ---: | ---: | ---: |
| During the edit or after rollback | 1 | 11 | 0 |
| After committing the edit and retrying with the old revision | 2 | 37 | 1 |

In this case all edits use that same write path. If another producer can send old snapshots later, keep separate revision keys. Either approach still needs a check when a worker finishes.

## Commit only the current result

For a report whose source and displayed result share one row, use the revision from the worker’s immutable snapshot in the write. Here `variant` just separates the cases in the same database.

```sql
UPDATE order_demo.reports
SET published_revision = $4, total_cents = $5
WHERE variant = $1 AND tenant = $2 AND report_id = $3
  AND revision = $4
RETURNING published_revision;
```

Under PostgreSQL [Read Committed](https://www.postgresql.org/docs/17/transaction-iso.html#XACT-READ-COMMITTED), if an edit wins a race for this row, the update checks its predicate again against the new row. A separate unlocked read followed by an unconditional write leaves a gap.

- Advance the revision on every relevant edit, even if the price goes back to 11 cents. Make readers check `published_revision = revision` before showing a total as current. When they differ, show a pending state.
- In a real service derive the tenant from trusted state and enforce permissions. Investigate zero rows before discarding a result. It could mean an edit, deletion or lost access.
- This check permits another write of the same revision. When duplicate delivery matters, test a [stable receipt key](../postgres-retry.mjs). Scope it to the owner and request in production and freeze the input identity. For historical reports, give each revision a distinct key and store separate results.
- A named queue can serialize consumers. A user can still edit the source while a job runs.

The example controls ordering. It does not measure its frequency, handle external effects or test crash recovery. No queue change is necessary. If your report lives in a separate table, see [a PostgreSQL version check with a live lease](../../queue-bridge/postgres/README.md#can-an-older-worker-still-publish) and [a late calculation after switching executors](../../queue-bridge/RECOVERY.md#what-if-the-old-run-finishes-last).
