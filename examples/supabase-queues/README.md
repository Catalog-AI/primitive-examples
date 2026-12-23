# Return a report from Supabase Queues

If a total fits in the request, query it directly. If the caller needs to leave and come back, keep a request ID and choose how the worker finishes.

- **SQL only.** Insert the result from `pgmq.pop` in one statement. A failed insert rolls back the removal too.
- **Waiting on another service.** Use `pgmq.read` with a visibility timeout. Save the checked result before archiving. Another worker can receive the same message after the timeout.

## Try both paths on one report

Use a fresh test database with [Supabase Queues enabled](https://supabase.com/docs/guides/queues/quickstart) or [PGMQ installed](https://github.com/pgmq/pgmq/blob/main/INSTALLATION.md). The database role needs permission to create a schema and a queue. No Data API setup or hosted job is needed.

Check the installed extension with `select extversion from pg_extension where extname = 'pgmq';`. A SQL-only installation has no extension row. This script was tested on PostgreSQL 17.12 with SQL-only PGMQ [1.5.1](https://github.com/pgmq/pgmq/tree/v1.5.1) and [85461cc](https://github.com/pgmq/pgmq/tree/85461cc64753f861f5b692bcedc63c0fdf6c5343). The [Supabase build matrix](https://github.com/supabase/postgres/blob/90c0fa736aa21e6c2d7bbc1059f8920e75174003/nix/ext/versions.json#L278-L287) also lists 1.4.4, where [pop checks the transaction start time](https://github.com/pgmq/pgmq/blob/v1.4.4/pgmq-extension/sql/pgmq.sql#L404-L427) and can miss a message sent later in the same transaction.

Run [report.sql](report.sql) as one script in the SQL editor, or from the repository root with `psql` configured for the test database.

```sh
psql -X -v ON_ERROR_STOP=1 -f examples/supabase-queues/report.sql
```

The SQL worker totals March sales to **200 cents** and excludes April. A savepoint rewinds the exercise to the queued request. The script then simulates a worker stopping after saving an external answer. A second read must return the same message with `read_ct = 2`. The worker finds the saved row for `r42` and `march`, then archives the message. Expect `r42 | march | 200` and a final rollback that removes the demo objects.

## Adapt it to your app

[Where does a worker put its answer?](https://github.com/pgmq/pgmq/issues/430) Store it in an application table. The [Supabase wrapper](https://supabase.com/docs/guides/queues/api) exposes `pgmq_public.send(queue_name, message, sleep_seconds)`. Put the request ID in the JSON message so callers need no header support. The script uses the underlying `pgmq` SQL functions. Separate API calls to pop and insert lose the atomicity of the SQL path.

Bind a unique request ID to its owner and immutable batch. Enqueue only on the first insert, in the same transaction. After a lost reply, check access and look up that request instead of sending again. A queue needs a consumer. Schedule the SQL statement or run a worker.

For external work, commit the read before leaving Postgres. Use a positive timeout in seconds. Zero forces immediate redelivery in the test. Check for a matching saved result before starting work. If an external call may have succeeded, reconcile with the provider before retrying. For a longer TypeScript calculation, the [Edge Function example](../edge-inventory/README.md) shows how a later request checks an approved run ID and retrieves its CSV.
