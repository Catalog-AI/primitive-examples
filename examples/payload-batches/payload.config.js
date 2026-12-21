import assert from "node:assert/strict";
import { once } from "node:events";
import { postgresAdapter } from "@payloadcms/db-postgres";
import { buildConfig } from "payload";

assert.ok(process.env.PGPASSWORD && process.env.DEMO_SECRET, "Use node run.mjs");
assert.notEqual(process.env.PAYLOAD_DROP_DATABASE, "true");

export const pool = {
  host: "127.0.0.1",
  port: 5432,
  database: "payload_demo",
  user: "payload_demo",
  password: process.env.PGPASSWORD,
  ssl: false,
  max: 4,
  connectionTimeoutMillis: 3000,
};

async function handler({ input, job }) {
  process.send({ type: "handler", id: String(job.id), at: Date.now() });
  if (input.label !== "gate") return { output: {} };

  // Keep the job pending on IPC while sampling the same worker's event loop.
  let samples = 0,
    maxGapMs = 0,
    last = performance.now();
  const tick = () => {
    const now = performance.now();
    maxGapMs = Math.max(maxGapMs, now - last);
    last = now;
    samples++;
  };
  const timer = setInterval(tick, 50);
  try {
    const release = once(process, "message", { signal: AbortSignal.timeout(20_000) });
    process.send({ type: "waiting" });
    const [message] = await release;
    assert.equal(message, "release");
    maxGapMs = Math.max(maxGapMs, performance.now() - last);
    return { output: { samples, maxGapMs: Math.round(maxGapMs) } };
  } finally {
    clearInterval(timer);
  }
}

export default buildConfig({
  secret: process.env.DEMO_SECRET,
  telemetry: false,
  typescript: { autoGenerate: false },
  collections: [],
  db: postgresAdapter({
    pool,
    disableCreateDatabase: true,
    push: process.env.NODE_ENV === "test",
  }),
  jobs: {
    deleteJobOnComplete: false,
    processingOrder() {
      // One scan per actual jobs.run call. Preserve Payload's FIFO order.
      process.send({ type: "scan", at: Date.now() });
      return "createdAt";
    },
    tasks: [
      {
        slug: "probe",
        inputSchema: [{ name: "label", type: "text", required: true }],
        handler,
      },
    ],
  },
});
