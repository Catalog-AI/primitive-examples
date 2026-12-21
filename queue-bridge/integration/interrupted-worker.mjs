// Child process for the crash test only. A hard exit bypasses every finally
// block, including the lease release and BullMQ's completion acknowledgement.
import { Worker, UnrecoverableError } from "bullmq";
import { Pool } from "pg";
import { createPlanBridge } from "../src/bridge.mjs";
import { createPlanWorker } from "../src/bullmq-worker.mjs";
import { createPostgresStore, membership } from "../src/stores/postgres.mjs";

process.once("message", ({ database, connection, queueName }) => {
  const pool = new Pool(database);
  const store = createPostgresStore(pool);
  store.finish = async () => process.exit(86);
  const bridge = createPlanBridge({
    store,
    authorize: membership(pool),
    leaseMs: 1500,
  });
  createPlanWorker({
    Worker,
    UnrecoverableError,
    queueName,
    connection,
    bridge,
    workerOptions: { lockDuration: 1000, stalledInterval: 250 },
  });
});
