import { join } from "node:path";
import Bree from "bree";

const bree = new Bree({
  root: false,
  logger: false,
  jobs: [{
    name: "invoice",
    path: join(import.meta.dirname, "invoice-worker/first-job/worker.mjs"),
    worker: { argv: ["work-next"], env: {} },
    timeout: 0,
    interval: "5s",
    closeWorkerAfterMs: 30_000,
  }],
  errorHandler() {
    if (process.exitCode) return;
    process.exitCode = 1;
    console.error("Pickup failed. Check the saved status and pending IDs before restarting.");
    void bree.stop();
  },
});

await bree.start();
