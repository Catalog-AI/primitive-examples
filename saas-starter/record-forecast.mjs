import { z } from "zod";

// Server side only. Use the signed-in owner and a client for one fixed Jobs
// project. A browser supplies only the stock revision. Never accept a result
// or provider run ID from the browser.
function valid(owner, revision) {
  return (
    Number.isSafeInteger(owner) &&
    owner > 0 &&
    z.uuid().safeParse(revision).success
  );
}

export async function submitForecast(sql, jobs, owner, requestId) {
  if (!valid(owner, requestId)) return false;
  const [row] = await sql`
    SELECT units, seed, trials, run_id, revision FROM stock
    WHERE revision = ${requestId} AND owner_id = ${owner}`;
  if (!row) return false;
  if (row.run_id) return true;

  const receipt = await jobs.runs.create("inventory", {
    input: { seed: row.seed, stock: row.units, trials: row.trials },
    idempotencyKey: "stock/" + row.revision,
  });
  if (
    receipt.job !== "inventory" ||
    typeof receipt.id !== "string" ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(receipt.id)
  )
    throw new Error("Unexpected inventory receipt");
  const bound = await sql`
    UPDATE stock SET run_id = ${receipt.id}
    WHERE revision = ${row.revision} AND owner_id = ${owner}
      AND units = ${row.units} AND seed = ${row.seed} AND trials = ${row.trials}
      AND (run_id IS NULL OR run_id = ${receipt.id})
    RETURNING id`;
  return bound.length === 1;
}

export async function recordForecast(sql, jobs, owner, requestId) {
  if (!valid(owner, requestId)) return false;
  const [request] = await sql`
    SELECT run_id, units, trials, seed FROM stock
    WHERE revision = ${requestId} AND owner_id = ${owner}
      AND run_id IS NOT NULL AND forecast IS NULL`;
  if (!request) return false;

  // No open database transaction while waiting on the provider.
  const run = await jobs.runs.get(request.run_id);
  if (run.id !== request.run_id || run.job !== "inventory")
    throw new Error("Unexpected inventory run");
  if (run.status !== "succeeded") return false;
  const result = z
    .strictObject({
      trials: z.literal(request.trials),
      stockouts: z.int().min(0).max(request.trials),
      totalShortfall: z.int().nonnegative(),
    })
    .parse(run.output);
  // The job draws at most 20 units per day for 30 days.
  if (
    result.totalShortfall < result.stockouts ||
    result.totalShortfall > result.stockouts * (600 - request.units)
  )
    throw new Error("Impossible inventory result");

  // Recheck the current row at the write. A competing completion can win once.
  const updated = await sql`
    UPDATE stock SET forecast = ${sql.json(result)}
    WHERE revision = ${requestId} AND owner_id = ${owner}
      AND run_id = ${request.run_id} AND units = ${request.units}
      AND seed = ${request.seed} AND trials = ${request.trials} AND forecast IS NULL
    RETURNING id`;
  return updated.length === 1;
}
