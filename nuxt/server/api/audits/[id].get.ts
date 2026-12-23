import { jobs, owner, store } from "../../utils/audit";

export default defineEventHandler(async (event) => {
  const session = owner(event);
  const row = store(db => db.prepare(
    "SELECT receipt FROM audits WHERE owner = ? AND id = ?",
  ).get(session, getRouterParam(event, "id")!));
  if (!row) throw createError({ statusCode: 404 });
  if (typeof row.receipt !== "string") return { status: "unconfirmed" };

  const job = await jobs().runs.get(row.receipt).catch(() => null);
  if (job?.job !== "price-audit" || job.id !== row.receipt)
    throw createError({ statusCode: 502 });
  if (job.status !== "succeeded") return { status: job.status };
  const data = job.output as { compared: number; changed: number; currency: string } | null;
  if (data?.currency !== "USD" || data.compared !== 2 ||
      !Number.isInteger(data.changed) || data.changed < 0 || data.changed > data.compared)
    return { status: "result_unavailable" };
  return { status: "succeeded", compared: data.compared, changed: data.changed };
});
