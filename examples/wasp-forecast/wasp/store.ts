import { randomUUID } from "node:crypto";
import type { PrismaClient } from "wasp/server";
import { result, snapshot } from "./jobs/model";
import { local, sample, type Runner, type Step } from "./local";
import { hosted } from "./hosted";

type Store = {
  User: PrismaClient["user"];
  ForecastTicket: PrismaClient["forecastTicket"];
};
type Principal = { id: string; isAdmin: boolean } | undefined;

export async function authorized(db: Store, actor: Principal) {
  return !!actor?.isAdmin && isAdmin(db, actor.id);
}

async function isAdmin(db: Store, id: string) {
  return !!(await db.User.findFirst({
    where: { id, isAdmin: true },
    select: { id: true },
  }));
}

export async function list(db: Store, ownerId: string) {
  const tickets = await db.ForecastTicket.findMany({
    where: { ownerId, owner: { isAdmin: true } },
    orderBy: [{ day: "desc" }, { engine: "asc" }],
    select: { id: true, day: true, state: true, engine: true, output: true },
    take: 14,
  });
  return {
    hostedEnabled: !!hosted(),
    tickets: tickets.map(({ output, ...ticket }) => ({
      ...ticket,
      forecast: output ? result.parse(JSON.parse(output)) : null,
    })),
  };
}

// Only the authenticated action calls this. No caller supplies a target,
// snapshot, owner, seed, day, version or idempotency key.
export async function request(
  db: Store,
  ownerId: string,
  engine: "local" | "hosted",
  recheck?: string,
) {
  const runner = engine === "local" ? local : hosted();
  if (!runner) return "unavailable";
  if (recheck) {
    const update = await db.ForecastTicket.updateMany({
      where: {
        id: recheck,
        ownerId,
        engine,
        state: "stopped",
        target: runner.target,
        owner: { isAdmin: true },
      },
      data: { state: "pending", checks: 0, dueAt: new Date(), lease: null },
    });
    return update.count === 1 ? "queued" : "unavailable";
  }

  const day = new Date().toISOString().slice(0, 10);
  const key = { ownerId, day, engine };
  const inserted = await db.ForecastTicket.createMany({
    data: [{ ...key, snapshot: JSON.stringify(sample(day)), target: runner.target }],
    skipDuplicates: true,
  });
  return inserted.count ? "queued" : "existing";
}

// Claim one due ticket, make at most one transition, then release it. Nothing
// waits for a hosted calculation or holds a database transaction over HTTP.
export async function checkOne(db: Store, now = new Date()) {
  const table = db.ForecastTicket;
  const row = await table.findFirst({
    where: { state: "pending", dueAt: { lte: now } },
    orderBy: { dueAt: "asc" },
  });
  if (!row) return;
  const lease = randomUUID();
  const claimed = await table.updateMany({
    where: { id: row.id, state: "pending", dueAt: row.dueAt, lease: row.lease },
    data: { lease, checks: { increment: 1 }, dueAt: new Date(+now + 120_000) },
  });
  if (!claimed.count) return;
  const current = { id: row.id, lease, state: "pending" };
  const stop = () =>
    table.updateMany({
      where: current,
      data: { state: "stopped", lease: null },
    });

  const runner: Runner | undefined =
    row.engine === "local" ? local : row.engine === "hosted" ? hosted() : undefined;
  if (
    !runner ||
    row.target !== runner.target ||
    row.checks >= 10 ||
    row.snapshot !== JSON.stringify(sample(row.day)) ||
    !(await isAdmin(db, row.ownerId))
  ) {
    await stop();
    return;
  }
  const input = snapshot.parse(JSON.parse(row.snapshot));
  let step: Step;
  try {
    step = await runner.step({ id: row.id, input, runId: row.runId });
  } catch {
    // The next scheduled check reuses the durable input, target and identity.
    // Leave the lease in place for backoff. Never log a credential or payload.
    return;
  }
  if (step.state === "stopped" && !step.runId) {
    await stop();
    return;
  }
  const saved = await table.updateMany({
    where: {
      ...current,
      owner: { isAdmin: true },
      ownerId: row.ownerId,
      day: row.day,
      snapshot: row.snapshot,
      target: row.target,
      runId: row.runId,
    },
    data:
      step.state === "ready"
        ? { state: "ready", lease: null, output: JSON.stringify(result.parse(step.result)) }
        : step.state === "stopped"
          ? { state: "stopped", runId: step.runId, lease: null }
          : { runId: step.runId, lease: null, dueAt: new Date(+now + 30_000) },
  });
  if (!saved.count) await stop();
}
