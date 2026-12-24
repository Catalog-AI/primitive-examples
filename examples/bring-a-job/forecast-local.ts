// Server only. This reads one trusted local sample, never a hosted run.
import { ok } from "node:assert/strict";
import { createHash } from "node:crypto";

type Access = { owner: string; stock: number };
type Result = { trials: number; stockouts: number; totalShortfall: number };
const digest = (text: string) => createHash("sha256").update(text).digest("hex");

function reply(code: number, status: string, result?: Result) {
  return Response.json({ status, result }, {
    status: code, headers: { "Cache-Control": "private, no-store" },
  });
}

export function localForecastGET(
  record: string | undefined,
  authorize: (request: Request) => Promise<Access | null>,
) {
  return async function GET(request: Request) {
    if (request.method !== "GET") return reply(405, "method");
    try {
      const access = await authorize(request);
      if (!access?.owner) return reply(404, "missing");
      ok(record);
      const { owner, input, answer, comparison } = JSON.parse(record);
      if (owner !== access.owner) return reply(404, "missing");
      ok(comparison.name === "measure" && digest(input) === comparison.inputSha256 &&
        digest(JSON.stringify(answer)) === comparison.resultSha256);

      const sample = JSON.parse(input);
      const { trials, stockouts, totalShortfall } = answer;
      ok(sample.seed === 2026 && sample.trials === 10000 && trials === sample.trials);
      ok(Number.isInteger(sample.stock) && sample.stock >= 0 && sample.stock <= 10000);
      ok(Number.isInteger(stockouts) && stockouts >= 0 && stockouts <= trials);
      ok(Number.isInteger(totalShortfall) && totalShortfall >= stockouts &&
        totalShortfall <= stockouts * Math.max(0, 600 - sample.stock));
      if (sample.stock !== access.stock) return reply(409, "stale");
      return reply(200, "local", { trials, stockouts, totalShortfall });
    } catch {
      return reply(503, "unverified");
    }
  };
}
