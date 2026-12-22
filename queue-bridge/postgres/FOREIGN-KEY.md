# Can a receipt insert wait after SKIP LOCKED?

Yes. `SKIP LOCKED` applies to the rows selected by the poller. A separate connection inserting a receipt for an already claimed job still has to check the foreign key. That check needs a key-share lock on the parent row, which conflicts with another transaction's `FOR UPDATE` lock.

In [worker.mjs](worker.mjs), the simple worker claims and inserts through the same transaction. The leased worker commits its claim before publication. This optional exercise models a refactor where the claiming transaction waits for a second connection to insert a receipt before committing.

Use a private, disposable PostgreSQL 17 instance with no other clients. In both terminals replace `/path/to/lab/socket` with its local Unix socket directory. Never use an application database. Stop if database creation fails, including if the name already exists.

## A. Claim one job

In terminal A, create a fresh database and open psql.

```sh
createdb -h /path/to/lab/socket -T template0 receipt_lock_lab &&
  psql -X -h /path/to/lab/socket -d receipt_lock_lab
```

Commit the fixture first so both sessions can see it. Leave the second transaction open after the query returns job 1.

```sql
BEGIN;
CREATE TABLE jobs (id integer PRIMARY KEY);
CREATE TABLE receipts (job_id integer NOT NULL REFERENCES jobs(id));
INSERT INTO jobs VALUES (1), (2);
COMMIT;

BEGIN;
SELECT id FROM jobs ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1;
```

## B. Try both receipts

In terminal B, open another connection to the same database.

```sh
psql -X -h /path/to/lab/socket -d receipt_lock_lab
```

The second poll should skip job 1 and return job 2. Its receipt should insert immediately. The insert for job 1 should report a lock timeout with SQLSTATE `55P03`. The receipts table has no unique constraint that could cause a competing write to wait.

```sql
BEGIN;
SET LOCAL lock_timeout = '500ms';
SET LOCAL statement_timeout = '5s';
SELECT id FROM jobs ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1;
INSERT INTO receipts VALUES (2) RETURNING job_id;
DO $$
BEGIN
  INSERT INTO receipts VALUES (1);
  RAISE EXCEPTION 'unexpected success for job 1';
EXCEPTION WHEN lock_not_available THEN
  RAISE NOTICE 'job 1 [%] %', SQLSTATE, SQLERRM;
END;
$$;
ROLLBACK;
\q
```

## A. Write through the claiming connection

Back in the original transaction, insert the same receipt. Expect one committed row for job 1. Session B rolled back its job 2 receipt.

```sql
SET LOCAL lock_timeout = '500ms';
INSERT INTO receipts VALUES (1) RETURNING job_id;
COMMIT;
TABLE receipts;
\q
```

On PostgreSQL 17.12 the second connection timed out with `55P03`. The claiming connection inserted job 1 and committed one receipt.

In an application, first check which connection runs the insert. A helper that calls the pool directly may use a new connection, even if its caller already opened a transaction. Pass the claiming client through when the job update and receipt must commit together. A separately committed receipt could survive a rollback of the claim. Changing the lock strength alone cannot make two commits atomic.

[Back to the worker comparison](README.md)

## Dispose

If interrupted, roll back any open transaction and quit both sessions. Only if you created this database above, remove it from that same disposable instance.

```sh
dropdb -i -h /path/to/lab/socket receipt_lock_lab
```
