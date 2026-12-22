import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import spec from "../jobs/inventory.json" with { type: "json" };

// Server-only. The application supplies this identity after authorization,
// and the reviewed deployment and spending limit from its own approval.
const positive = z.int().positive().max(2147483647);
const owner = z.strictObject({
  user: positive,
  team: positive,
  membership: positive,
});
const day = z.iso.date().refine((x) => x >= "2000-01-01" && x <= "9999-12-31");
const deployment = z.strictObject({
  workspaceId: z.string().regex(/^ws_[a-f0-9]{32}$/),
  projectId: z.string().regex(/^prj_[a-f0-9]{32}$/),
  environment: z.enum(["development", "production"]),
  versionId: z.string().regex(/^ver_[a-f0-9]{32}$/),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  maximumCreditMicroUsd: z.int().nonnegative(),
});
const request = owner.extend({ date: day });
const closing = request.extend({
  units: z.int().min(0).max(10000),
  target: deployment,
});

function authorized(sql, who) {
  return sql`EXISTS (SELECT 1 FROM team_members m JOIN users u ON u.id=m.user_id
     WHERE m.id=${who.membership} AND m.user_id=${who.user} AND m.team_id=${who.team}
       AND m.role='owner' AND u.deleted_at IS NULL)`;
}

function matches(sql, who) {
  return sql`membership_id=${who.membership} AND owner_id=${who.user}
    AND team_id=${who.team} AND ${authorized(sql, who)}`;
}

// Call when the source closes, independently of any later delivery.
// A second approval cannot overwrite the first one, even before submission.
export async function approveDay(sql, snapshot) {
  const row = closing.parse(snapshot);
  const [record] = await sql`
    INSERT INTO daily_inventory (membership_id,owner_id,team_id,day,units,target)
    SELECT ${row.membership},${row.user},${row.team},${row.date}::date,${row.units},${sql.json(row.target)}
    WHERE ${authorized(sql, row)}
      AND ${row.date}::date < (clock_timestamp() AT TIME ZONE 'UTC')::date
    ON CONFLICT (membership_id,day) DO NOTHING
    RETURNING submission_id`;
  if (record) return "approved";
  const [same] = await sql`SELECT 1 FROM daily_inventory
    WHERE ${matches(sql, row)} AND day=${row.date} AND units=${row.units}
      AND target=${sql.json(row.target)}`;
  if (!same) throw Error("Day not available for this approval");
  return "unchanged";
}

async function checkClient(jobs, row) {
  if (
    jobs.baseUrl !== "https://primitivesystems.dev" &&
    !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(jobs.baseUrl)
  )
    throw Error("Check the Jobs origin");
  const me = await jobs.me();
  const target = deployment.parse(row.target);
  if (
    me.workspaceId !== target.workspaceId ||
    me.projectId !== target.projectId ||
    me.environment !== target.environment ||
    !["aws", "local-docker"].includes(me.backend) ||
    !Array.isArray(me.scopes) ||
    !me.scopes.includes("read")
  )
    throw Error("Check the Jobs project");
  if (row.run_id) return;
  if (!me.scopes.includes("run")) throw Error("Run scope required");
  const { name, timeoutSeconds, maxAttempts, inputSchema } = spec;
  const job = (await jobs.jobs.list()).items.find((j) => j.name === name);
  const v = job?.versions.find((x) => x.id === target.versionId);
  if (
    !v?.active ||
    job.activeVersionId !== target.versionId ||
    v.digest !== target.digest ||
    v.timeoutSeconds !== timeoutSeconds ||
    v.maxAttempts !== maxAttempts ||
    !isDeepStrictEqual(v.inputSchema, inputSchema)
  )
    throw Error("Check the approved inventory version");
  const q = await jobs.estimate({ timeoutSeconds, maxAttempts });
  // The released job reserves 60 s of overhead on each attempt.
  if (
    !Number.isSafeInteger(q.reservedSeconds) ||
    q.reservedSeconds !== (timeoutSeconds + 60) * maxAttempts ||
    !Number.isSafeInteger(q.microUsdPerSecond) ||
    q.microUsdPerSecond < 0 ||
    (me.backend === "aws" && !q.microUsdPerSecond) ||
    !Number.isSafeInteger(q.maxCreditMicroUsd) ||
    q.reservedSeconds * q.microUsdPerSecond !== q.maxCreditMicroUsd ||
    q.maxCreditMicroUsd > target.maximumCreditMicroUsd
  )
    throw Error("Check the credit hold for this day");
}

function verifyRun(run, row) {
  if (
    !/^run_[0-9a-f]{32}$/.test(run.id) ||
    typeof run.id !== "string" ||
    (row.run_id && run.id !== row.run_id) ||
    run.job !== spec.name ||
    run.versionId !== row.target.versionId
  )
    throw Error("Check the inventory run before continuing");
}

const finalStates = ["failed", "timed_out", "cancelled", "succeeded"];

function outcome(run, row) {
  if (
    [
      "queued",
      "starting",
      "running",
      "retry_wait",
      "cancel_requested",
    ].includes(run.status)
  )
    return {};
  if (
    !finalStates.includes(run.status) ||
    !run.finishedAt ||
    !run.usage?.settledAt ||
    run.usage.settlementCount !== 1 ||
    run.usage.reservedSeconds !==
      (spec.timeoutSeconds + 60) * spec.maxAttempts ||
    !Number.isSafeInteger(run.usage.usedSeconds) ||
    run.usage.usedSeconds < 0 ||
    !Number.isSafeInteger(run.usage.releasedSeconds) ||
    run.usage.releasedSeconds < 0 ||
    run.usage.usedSeconds + run.usage.releasedSeconds !==
      run.usage.reservedSeconds ||
    !Number.isSafeInteger(run.costMicroUsd) ||
    run.costMicroUsd < 0 ||
    run.costMicroUsd > row.target.maximumCreditMicroUsd
  )
    throw Error("Check the final run and settlement");
  const settled = { status: run.status, costMicroUsd: run.costMicroUsd };
  if (run.status !== "succeeded") return settled;
  const { stockouts, totalShortfall } = z
    .strictObject({
      trials: z.literal(100000),
      stockouts: z.int().min(0).max(100000),
      totalShortfall: z.int().nonnegative(),
    })
    .parse(run.output);
  if (
    totalShortfall < stockouts ||
    totalShortfall > stockouts * (600 - row.units)
  )
    throw Error("Impossible inventory result");
  return { ...settled, stockouts, totalShortfall };
}

// Advance one previously approved day by one step. A lease reduces duplicate
// calls. If the caller dies, the next holder reuses the same submission ID.
export async function advanceDay(sql, jobs, selection) {
  const step = await advanceStep(sql, jobs, selection);
  return step.state;
}

async function advanceStep(sql, jobs, selection, collectId = null) {
  const key = request.parse(selection);
  const [row] = await sql`UPDATE daily_inventory
    SET lease=gen_random_uuid(),lease_until=clock_timestamp()+interval '90 seconds'
    WHERE ${matches(sql, key)} AND day=${key.date} AND outcome IS NULL
      AND (${collectId}::text IS NULL OR run_id=${collectId})
      AND (lease IS NULL OR lease_until<=clock_timestamp())
      AND (run_id IS NOT NULL OR approved_at>clock_timestamp()-interval '7 days')
    RETURNING submission_id,lease,units,target,run_id`;
  if (!row) return { state: "unchanged" };
  const stillHeld = () => sql`${matches(sql, key)} AND day=${key.date}
    AND submission_id=${row.submission_id} AND units=${row.units}
    AND target=${sql.json(row.target)} AND lease=${row.lease}
    AND lease_until>clock_timestamp() AND outcome IS NULL
    AND run_id IS NOT DISTINCT FROM ${row.run_id}`;
  await checkClient(jobs, row);
  const [fresh] = await sql`SELECT 1 FROM daily_inventory WHERE ${stillHeld()}
    AND (run_id IS NOT NULL OR approved_at>clock_timestamp()-interval '7 days')`;
  if (!fresh) return { state: "unchanged" };
  const run = row.run_id
    ? await jobs.runs.get(row.run_id)
    : await jobs.runs.create(spec.name, {
        input: { stock: row.units, seed: 41, trials: 100000 },
        idempotencyKey: "daily-inventory/" + row.submission_id,
      });
  verifyRun(run, row);
  // A creation receipt may already say succeeded after a lost reply.
  // Only a separate read contains the result and the settlement.
  const result = row.run_id ? outcome(run, row) : {};
  const [saved] = await sql`
    UPDATE daily_inventory SET run_id=${run.id}, outcome=${result.status ?? null},
      stockouts=${result.stockouts ?? null},shortfall=${result.totalShortfall ?? null},
      cost_micro_usd=${result.costMicroUsd ?? null},
      lease=NULL,lease_until=NULL
    WHERE ${stillHeld()} RETURNING run_id`;
  if (!saved) return { state: "unchanged" };
  return {
    state: result.status ?? (row.run_id ? "waiting" : "submitted"),
    collectId: !row.run_id && finalStates.includes(run.status) ? run.id : null,
  };
}

// Use once per authenticated invocation. Never spin or wait for a worker.
export async function catchUpOnce(sql, jobs, who, from, through) {
  const report = await dailyReport(sql, who, from, through);
  if (!report || report.csv) return report;
  const next = report.days.find(({ state }) =>
    ["approved", "waiting", "busy"].includes(state),
  );
  if (!next || next.state === "busy") return report;
  await advanceDay(sql, jobs, { ...who, date: next.date });
  return dailyReport(sql, who, from, through);
}

// Spend at most two steps on the oldest unfinished date and its successor.
// A completed receipt takes priority over submitting another day.
export async function advanceSchedule(sql, jobs, who, from, through) {
  const report = await dailyReport(sql, who, from, through);
  if (!report || report.csv) return report;
  const [first, next] = report.days.filter((d) => d.state !== "succeeded");
  if (!["approved", "waiting"].includes(first?.state)) return report;

  const selection = { ...who, date: first.date };
  const step = await advanceStep(sql, jobs, selection);
  if (step.collectId) {
    // A recovered result could expire before tomorrow. Claim a fresh lease
    // and validate the saved run, even when the receipt says it succeeded.
    await advanceStep(sql, jobs, selection, step.collectId);
  } else if (step.state === "succeeded" && next?.state === "approved") {
    await advanceDay(sql, jobs, { ...who, date: next.date });
  }
  return dailyReport(sql, who, from, through);
}

// The application requests a bounded range. Generate calendar dates, not
// 24-hour offsets from a callback timestamp. Never silently omit a gap.
async function readDays(sql, identity, from, through) {
  const who = owner.parse(identity);
  const start = Date.parse(day.parse(from)),
    end = Date.parse(day.parse(through));
  const n = (end - start) / 86400000 + 1;
  if (!Number.isInteger(n) || n < 1 || n > 31)
    throw Error("Select 1 to 31 days");
  const rows = await sql`WITH dates AS (
    SELECT ${from}::date+i AS d FROM generate_series(0,${n - 1}::int) i
  ) SELECT to_char(d,'YYYY-MM-DD') AS date,r.units,r.stockouts,r.shortfall,r.target,r.cost_micro_usd,
      CASE WHEN r.submission_id IS NULL THEN 'missing'
           WHEN r.outcome IS NOT NULL THEN r.outcome
           WHEN r.lease_until>clock_timestamp() THEN 'busy'
           WHEN r.run_id IS NOT NULL THEN 'waiting'
           WHEN r.approved_at<=clock_timestamp()-interval '7 days' THEN 'expired'
           ELSE 'approved' END AS state
    FROM dates LEFT JOIN daily_inventory r ON r.day=d AND ${matches(sql, who)}
    WHERE ${authorized(sql, who)} ORDER BY d`;
  return rows.length === n ? rows : null;
}

// Server-side reconciliation for the current membership only. Authorize
// access to usage separately. Keep credit data out of the customer CSV.
export async function dailyCredit(sql, identity, from, through) {
  const rows = await readDays(sql, identity, from, through);
  if (!rows) return null;
  const projects = new Set();
  const days = rows.map(({ date, state, target, cost_micro_usd }) => {
    if (target)
      projects.add(
        JSON.stringify([
          target.workspaceId,
          target.projectId,
          target.environment,
        ]),
      );
    // postgres.js returns bigint as text. A missing amount is not zero.
    const costMicroUsd =
      cost_micro_usd === null
        ? null
        : z.int().nonnegative().parse(Number(cost_micro_usd));
    return { date, state, costMicroUsd };
  });
  if (projects.size > 1)
    return {
      days,
      knownCostMicroUsd: null,
      totalCostMicroUsd: null,
      reason: "Split the range at a project or environment change",
    };
  const known = days.filter((d) => d.costMicroUsd !== null);
  const subtotal = known.length
    ? z
        .int()
        .nonnegative()
        .parse(known.reduce((sum, d) => sum + d.costMicroUsd, 0))
    : null;
  return {
    days,
    knownCostMicroUsd: subtotal,
    totalCostMicroUsd: known.length === days.length ? subtotal : null,
  };
}

export async function dailyReport(sql, identity, from, through) {
  const rows = await readDays(sql, identity, from, through);
  if (!rows) return null;
  const days = rows.map(({ date, state }) => ({ date, state }));
  if (days.some((d) => d.state !== "succeeded")) return { days, csv: null };
  // Keep a single model and destination across the CSV. The approved
  // spending limit can change independently on a later day.
  const reference = rows[0].target;
  for (const row of rows)
    for (const field of ["workspaceId", "projectId", "environment", "digest"]) {
      if (row.target[field] !== reference[field])
        return {
          days,
          csv: null,
          reason: "Split the range at a model or project change",
        };
    }
  const lines = rows.map((r) =>
    [r.date, r.units, 100000, r.stockouts, r.shortfall].join(","),
  );
  return {
    days,
    csv:
      "date_utc,stock,trials,stockouts,total_shortfall\n" +
      lines.join("\n") +
      "\n",
  };
}

// Read from an independent monitor, even if the scheduled worker never ran.
// The caller specifies the actual UTC closing date promised to the customer.
export async function checkDailyDeadline(sql, who, from, due) {
  const report = await dailyReport(sql, who, from, due);
  if (!report) return null;
  return {
    due: report.days.at(-1),
    olderOpen: report.days
      .slice(0, -1)
      .filter((day) => day.state !== "succeeded"),
    rangeReady: report.csv !== null,
    review: report.reason ?? null,
  };
}
