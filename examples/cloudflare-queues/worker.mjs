import { advanceHosted } from "./hosted.mjs";

const trials = 100_000;

// The same random stream as jobs/inventory.ts, cut only between whole months.
async function advanceLocal(env, row) {
  let { seed, stockouts, shortfall } = row;
  const stop = Math.min(trials, row.trials + 25_000);
  for (let i = row.trials; i < stop; i++) {
    let demand = 0;
    for (let day = 0; day < 30; day++) {
      seed = (seed * 48271) % 2147483647;
      demand += Math.floor((seed * 21) / 2147483647);
    }
    if (demand > row.stock) {
      stockouts++;
      shortfall += demand - row.stock;
    }
  }

  const phase = stop === trials ? "done" : "ready";
  const saved = await env.DB.prepare(`
    UPDATE reports SET trials=?, seed=?, stockouts=?, shortfall=?, phase=?
    WHERE id=? AND phase='ready' AND trials=? AND version IS NULL
  `).bind(stop, seed, stockouts, shortfall, phase, row.id, row.trials).run();

  // Only the writer sends a continuation. A lost send leaves this delivery
  // unacknowledged, so it can resume at the new cursor.
  if (saved.meta.changes && phase === "ready") {
    await env.REPORTS.send({ id: row.id });
  }
}

export function readReport(db, owner, id) {
  return db.prepare(`
    SELECT stock, trials, stockouts, shortfall AS totalShortfall FROM reports
    WHERE owner=? AND id=? AND phase='done'
  `).bind(owner, id).first();
}

async function deliver(env, id) {
  if (typeof id !== "string" || !/^[a-f0-9]{32}$/.test(id)) return;
  const row = await env.DB.prepare(`
    SELECT * FROM reports WHERE id=? AND phase IN ('ready','waiting')
  `).bind(id).first();
  if (!row) return;
  if (row.version !== null) return advanceHosted(env, row, trials);
  await advanceLocal(env, row);
}

export default {
  async queue(batch, env) {
    for (const message of batch.messages) {
      try {
        if (await deliver(env, message.body?.id) === "pending") message.retry();
        else message.ack();
      } catch {
        // Use the consumer's retry delay and dead-letter queue.
        message.retry();
      }
    }
  },
};
