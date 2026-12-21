// Disposable benchmark child. No application URLs or credentials.
import { Worker, UnrecoverableError } from "bullmq";
import { Pool } from "pg";
import { createPlanBridge } from "../src/bridge.mjs";
import { createPlanWorker } from "../src/bullmq-worker.mjs";
import { createPostgresStore, membership } from "../src/stores/postgres.mjs";

process.once("message", async ({ database, connection, queueName }) => {
  if (database.host !== "127.0.0.1" || connection.host !== "127.0.0.1")
    throw Error("Disposable loopback fixtures only");
  const pool = new Pool({ ...database, max: 1 });
  const worker = createPlanWorker({
    Worker,
    UnrecoverableError,
    queueName,
    connection,
    bridge: createPlanBridge({
      store: createPostgresStore(pool),
      authorize: membership(pool),
      rollout: () => "inline",
    }),
    concurrency: 1,
    workerOptions: { lockDuration: 120_000 },
  });
  process.once("disconnect", async () => {
    await worker.close(true);
    await pool.end();
  });
  await Promise.all([worker.waitUntilReady(), pool.query("select 1")]);
  process.send(process.memoryUsage.rss());
});
