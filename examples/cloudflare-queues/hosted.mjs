// Optional development path. Only a trusted, cost-approved row can start a run.
function check(ok) {
  if (!ok) throw new Error("Check the inventory project and run");
}

async function request(env, path, submission) {
  const headers = { Authorization: `Bearer ${env.PRIMITIVE_API_KEY}` };
  if (submission) {
    headers["Idempotency-Key"] = `queue-inventory/${submission.id}`;
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(`https://primitivesystems.dev/v1${path}`, {
    method: submission ? "POST" : "GET",
    redirect: "manual",
    signal: AbortSignal.timeout(8000),
    headers,
    body: submission && JSON.stringify({ input: submission.input }),
  });
  check(res.status === (submission ? 202 : 200));
  return res.json();
}

export async function advanceHosted(env, row, trials) {
  check(env.ALLOW_HOSTED === "true" && env.PRIMITIVE_API_KEY);
  const me = await request(env, "/me");
  check(me.workspaceId === row.workspace && me.projectId === row.project &&
    me.environment === "development" && Array.isArray(me.scopes) &&
    me.scopes.toSorted().join(",") === "read,run");

  if (row.phase === "ready") {
    const { items } = await request(env, "/jobs");
    const job = items.find((j) => j.name === "inventory");
    const version = job?.versions.find((v) => v.id === row.version);
    check(job?.activeVersionId === row.version && version?.active === true &&
      version.timeoutSeconds === 120 && version.maxAttempts === 2);

    // Claim before POST. A missing reply needs explicit reconciliation.
    const claim = await env.DB.prepare(`
      UPDATE reports SET phase='unconfirmed' WHERE id=? AND phase='ready'
      AND run_id IS NULL AND approved_until BETWEEN unixepoch()+1 AND unixepoch()+3600
    `).bind(row.id).run();
    if (!claim.meta.changes) return;

    const receipt = await request(env, "/jobs/inventory/runs", {
      id: row.id, input: { seed: 41, stock: row.stock, trials },
    });
    check(/^run_[a-f0-9]{32}$/.test(receipt.id) &&
      receipt.job === "inventory" && receipt.versionId === row.version);
    const saved = await env.DB.prepare(`
      UPDATE reports SET run_id=?, phase=CASE WHEN phase='revoked' THEN phase ELSE 'waiting' END
      WHERE id=? AND run_id IS NULL
    `).bind(receipt.id, row.id).run();
    return saved.meta.changes ? "pending" : undefined;
  }

  check(/^run_[a-f0-9]{32}$/.test(row.run_id));
  const run = await request(env, `/runs/${row.run_id}`);
  check(run.id === row.run_id && run.job === "inventory" && run.versionId === row.version);
  if (["queued", "starting", "running", "retry_wait", "cancel_requested"].includes(run.status)) {
    return "pending";
  }
  if (["failed", "timed_out", "cancelled"].includes(run.status)) {
    await env.DB.prepare(`
      UPDATE reports SET phase='failed' WHERE id=? AND phase='waiting' AND run_id=?
    `).bind(row.id, row.run_id).run();
    return;
  }

  check(run.status === "succeeded" && run.output?.trials === trials);
  const { stockouts, totalShortfall } = run.output;
  check(Number.isInteger(stockouts) && stockouts >= 0 && stockouts <= trials &&
    Number.isInteger(totalShortfall) && totalShortfall >= stockouts &&
    totalShortfall <= stockouts * Math.max(0, 600 - row.stock));
  await env.DB.prepare(`
    UPDATE reports SET phase='done', trials=?, stockouts=?, shortfall=?
    WHERE id=? AND phase='waiting' AND run_id=?
  `).bind(trials, stockouts, totalShortfall, row.id, row.run_id).run();
}
