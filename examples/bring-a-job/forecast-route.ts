// Server only. Use the same durable database on every app instance.
import { ok } from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { stagedRun, type Sample, type Target } from "./hosted.mjs";

// Commit each statement before resolving. Never log SQL parameters.
export type Query = (sql: string, values: string[]) => Promise<{ rows: Record<string, unknown>[] }>;
type Access = { owner: string; target: Target; readKey: string };
type Authorize = (request: Request, id: string) => Promise<Access | null>;
const validId = (id: string) => typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id);
const where = "workspace_id=$1 AND project_id=$2 AND owner_id=$3 AND request_id=$4";
const key = (owner: string, id: string, target: Target) => [target.workspaceId, target.projectId, owner, id];

function forecast(value: unknown) {
  ok(value && typeof value === "object" && Object.keys(value).length === 3 &&
    "trials" in value && "stockouts" in value && "totalShortfall" in value);
  const { trials, stockouts, totalShortfall } = value;
  ok(typeof trials === "number" && typeof stockouts === "number" && typeof totalShortfall === "number");
  ok([trials, stockouts, totalShortfall].every(Number.isSafeInteger));
  ok(trials >= 1 && trials <= 1_000_000 && stockouts >= 0 && stockouts <= trials &&
    totalShortfall >= stockouts && totalShortfall <= 600 * stockouts);
  return { trials, stockouts, totalShortfall };
}

// Trusted server task only. Review the returned digest before calling submit.
export function forecastTrial(query: Query, owner: string, id: string, target: Target) {
  ok(validId(id));
  const fixed = structuredClone(target);
  const keys = key(owner, id, fixed);
  const trial = (answer?: string) => stagedRun({
    async get() {
      const { rows } = await query("SELECT body FROM forecast_trials WHERE " + where, keys);
      const body = rows[0]?.body;
      return typeof body === "string" ? body : null;
    },
    async swap(_owner, _id, before, after) {
      if (before === null) {
        ok(answer);
        const inserted = await query(
          "INSERT INTO forecast_trials (workspace_id, project_id, owner_id, request_id, body, answer) " +
          "VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING request_id",
          [...keys, after, answer]);
        return inserted.rows.length === 1;
      }
      const updated = await query("UPDATE forecast_trials SET body=$5 WHERE " + where +
        " AND body=$6 RETURNING request_id", [...keys, after, before]);
      return updated.rows.length === 1;
    },
  }, owner, id, fixed);

  return {
    prepare(sample: Sample) {
      forecast(sample.savedResult);
      // Keep the original order of keys for the local worker's receipt.
      return trial(JSON.stringify(sample.savedResult)).prepare(sample);
    },
    submit: trial().submit,
  };
}

function reply(code: number, status: string, result?: ReturnType<typeof forecast>) {
  return Response.json({ status, result }, { status: code, headers: { "Cache-Control": "private, no-store" } });
}

// Mount at app/api/forecasts/[id]/route.ts. No write, run search or submission.
export function forecastGET(query: Query, authorize: Authorize) {
  return async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const { id } = await context.params;
      const access = validId(id) && await authorize(request, id);
      if (!access) return reply(404, "missing");
      const { owner, readKey } = access;
      const target = structuredClone(access.target);
      const { rows } = await query("SELECT body, answer FROM forecast_trials WHERE " + where, key(owner, id, target));
      const row = rows[0];
      if (!row) return reply(404, "missing");
      const { body, answer } = row;
      ok(typeof body === "string" && typeof answer === "string");
      const saved = JSON.parse(answer);
      const reader = stagedRun({ get: () => body, swap: () => false }, owner, id, target);
      const { status } = await reader.check(readKey, saved);

      // Access or project membership can change while the SDK is reading.
      const now = await authorize(request, id);
      if (now?.owner !== owner || !isDeepStrictEqual(now.target, target)) return reply(404, "missing");
      if (status === "pending") return reply(202, status);
      if (status === "unverified") return reply(503, status);
      if (status !== "matched") return reply(409, status);
      return reply(200, status, forecast(saved));
    } catch {
      return reply(503, "unverified");
    }
  };
}
