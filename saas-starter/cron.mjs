import { createHash, timingSafeEqual } from "node:crypto";
import { advanceSchedule } from "./daily-inventory.mjs";

const hash = (text) => createHash("sha256").update(text).digest();

function authentic(request, secret) {
  // Visible ASCII only, so an unset, blank or short secret never matches.
  if (typeof secret !== "string" || !/^[\x21-\x7e]{16,}$/.test(secret))
    return false;
  const given = request.headers.get("authorization") ?? "";
  return timingSafeEqual(hash(given), hash("Bearer " + secret));
}

function reply(status, state, headers) {
  return Response.json(
    { state },
    { status, headers: { ...headers, "cache-control": "no-store" } },
  );
}

// Server-only, Node.js runtime. In a Next.js route handler:
//   export const GET = (request) =>
//     cronTick(request, process.env.CRON_SECRET, loadInputs);
// loadInputs returns { sql, jobs, who, from, through } from server records.
// It runs only after authentication. Never derive its values from the request.
export async function cronTick(request, secret, loadInputs) {
  // Next.js can answer HEAD by calling the exported GET handler.
  if (request.method !== "GET") return reply(405, "rejected", { allow: "GET" });
  if (!authentic(request, secret))
    return reply(401, "rejected", { "www-authenticate": "Bearer" });
  if (request.url.includes("?")) return reply(400, "rejected");

  let report;
  try {
    const { sql, jobs, who, from, through } = await loadInputs();
    report = await advanceSchedule(sql, jobs, who, from, through);
  } catch {
    // The provider may have accepted a run. A later tick reuses its key.
    return reply(503, "unconfirmed");
  }
  if (!report) return reply(409, "unavailable");
  if (report.csv) return reply(200, "ready");
  const open = report.days.find((d) => d.state !== "succeeded")?.state;
  if (["approved", "waiting", "busy"].includes(open))
    return reply(202, "pending");
  // Another tick cannot fix a missing approval, a failed or expired day,
  // or a range that spans two models or projects.
  return reply(409, open === "missing" ? "missing" : "review");
}
