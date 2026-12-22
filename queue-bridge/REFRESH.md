# Why is a package missing after every BullMQ job completed?

Check the revision in the published index against the source. In this [reproduction](refresh.mjs), four uploads commit and both jobs finish successfully. The index still has **zero of the four packages**. A guard correctly rejects both stale writes. Nothing asks the worker to try the current revision.

For a replaceable index, queue a request to **read this channel again**. Read the current revision and all its packages together when work starts. Publish only if that revision still owns the channel. Use a separate key per tenant, channel and output variant.

## Run the eight cases

Use Node 24.20.0 through 24.x. From `queue-bridge`, [install the locked packages](README.md#install-the-test-dependencies) and [pull the two local Docker images](README.md#exercise-real-queue-recovery). Then run

```sh
node refresh.mjs
```

This starts disposable Redis and PostgreSQL containers on loopback. It needs no application credentials. Each line is one case. A failed assertion exits with an error. A line with `fresh: false` reproduces an expected miss.

## Move one upload across the claim

The worker claims revision 1. Uploads 2 and 3 commit before it finishes. The last three cases add upload 4 just before or just after the worker claims the follow-up. The test uses real queue transitions with automatic fetching disabled so each boundary is observable without a sleep.

| Queue policy | Notifications in arrival order | State when 4 arrives | Payloads claimed | Revisions used | Published |
| --- | --- | --- | --- | --- | --- |
| Every job | 1, 2, 3 | — | 1, 2, 3 | 1, 2, 3 | 3 |
| Simple deduplication | 1, 2, 3 | — | 1 | 1 | None |
| Keep last | 1, 2, 3 | — | 1, 3 | 1, 3 | 3 |
| Keep last | 1, 3, 2 | — | 1, 2 | 1, 2 | None |
| Keep last and reload | 1, 3, 2 | — | 1, 2 | 1, 3 | 3 |
| Keep last | 1, 2, 3, 4 | Waiting | 1, 3 | 1, 3 | None |
| Keep last and reload | 1, 2, 3, 4 | Waiting | 1, 3 | 1, 4 | 4 |
| Keep last | 1, 2, 3, 4 | Active | 1, 3, 4 | 1, 3, 4 | 4 |

With [`keepLastIfActive`](https://docs.bullmq.io/guide/jobs/deduplication) in BullMQ 6.7.16 on Redis, **last** means the last notification received during active work. Revision 2 can arrive after revision 3. Once the follow-up is waiting, a fourth add can return its job ID while leaving the stored payload unchanged. The test reads the job back from Redis and compares every published entry with the committed packages.

## Apply the fix to a rebuild

```js
await queue.add("index", { channelId }, {
  deduplication: { id: refreshKey, keepLastIfActive: true },
});
```

Use a trusted, scoped channel identifier. The example keeps synthetic snapshots in each payload so the two read strategies can be compared on identical inputs. In an application, load from the authoritative store and check access there. Increment the revision in the same transaction as every source change. For the single channel in the example, publication is one conditional update.

```sql
update channel set published = $1, entries = $2 where revision = $1;
```

Scope the update by channel and tenant in a shared table. Zero rows means this snapshot did not publish. A revision check cannot generate a missing notification. Persist the refresh request with the edit, retry failed delivery and reconcile channels whose published revision still trails the source. This exercise assumes delivery and successful processing. It does not test crashes or a write to an external object store.

Only combine work when one current result covers every earlier request. Keep [separate obligations](RECOVERY.md#why-did-two-completed-jobs-produce-only-one-report) for billed events, requested historical exports or deliveries with different permissions.

[GitLab’s Helm index incident](https://gitlab.com/gitlab-org/gitlab/-/merge_requests/259122) motivated this example. Its Sidekiq fix schedules another rebuild for uploads during a running rebuild. The reordered notifications and waiting gap here are synthetic BullMQ cases.
