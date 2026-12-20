# Identical files after a retry can hide a second write

**December 18, 2026** · [Reproduce on PostgreSQL](../examples/postgres-retry.mjs) · [Reproduce on SQLite](../examples/worker-crash.mjs)

For each storage engine we generated the same 100,000 synthetic rows. Attempt one committed the CSV and exited with code 42 before acknowledging success. Attempt two generated the same bytes and exited normally. We changed only the key policy between the two runs on each engine.

| Local store | Key on the second attempt | Exits | Committed records | Bytes per record |
| --- | --- | --- | ---: | ---: |
| PostgreSQL 17 | Reuse the export ID | 42, 0 | 1 | 2,377,880 |
| PostgreSQL 17 | New attempt ID | 42, 0 | 2 | 2,377,880 |
| SQLite in Node 24 | Reuse the export ID | 42, 0 | 1 | 2,377,880 |
| SQLite in Node 24 | New attempt ID | 42, 0 | 2 | 2,377,880 |

All records had SHA-256 `0521686ea4ff8ff6890666933705c377ba11b5cbc4a9bc39f91a015d6b43b10e`. If you only checked the file and the final exit code, both duplicate cases would look fine.

## Reproduce locally

From this repository, use Node 24.20 or later on the 24.x line. The first command needs only Node. For the second, put PostgreSQL 17's `initdb`, `pg_ctl` and `psql` on PATH on macOS or Linux. Run as a regular user.

```sh
node examples/check.mjs
node examples/postgres-retry.mjs
```

The PostgreSQL test creates and removes a temporary cluster with a private local socket and no TCP listener. It passes no credentials or inherited database settings. Both examples keep the CSV and ID together so the database enforces uniqueness atomically.

For a file you can inspect, [export the two PostgreSQL traces](retry-trace.md). The [retry inspector](https://primitivesystems.dev/tools/retry-inspector) reads the receipts locally and can save a summary without the original identifiers.

## Apply it to a real queue

Use a durable identity tied to the owner and the requested export, then verify that every reuse has the same input fingerprint. In PostgreSQL a [unique constraint with ON CONFLICT](https://www.postgresql.org/docs/current/sql-insert.html) can protect the receipt. Check that a conflicting row refers to the expected content. A different payload under the same key is an error. A [SKIP LOCKED claim](https://www.postgresql.org/docs/current/sql-select.html) can help distribute work among consumers, but the claim alone cannot prevent a second effect after a lease expires.

The experiment covers one database transaction. Sending email, charging a card or writing to object storage adds another system. Keep an outbox, propagate a stable key to the receiver and reconcile the receiver's ledger. If records are missing, report the outcome as unknown.

For a private file, [test the app restart and download boundary](../nextjs/README.md). For a hosted synthetic example, use the [free crash trial](https://primitivesystems.dev/try). It uses a smaller fixture and a different artifact store. [Compare runtimes and costs](compare.md) only after the write semantics are clear.
