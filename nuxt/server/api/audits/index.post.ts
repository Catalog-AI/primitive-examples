import { jobs, owner, reserve, store } from "../../utils/audit";

export default defineEventHandler(async (event) => {
  const session = owner(event);
  // Another tab may have replaced this tab's session cookie since the lost reply.
  const expected = getHeader(event, "x-audit-id");
  if (expected !== undefined && !store(db => db.prepare(
    "SELECT 1 FROM audits WHERE id = ? AND owner = ?",
  ).get(expected, session))) throw createError({ statusCode: 404 });
  const row = reserve(session);
  if (!row.receipt) {
    // A repeat POST can start a first job if the first call never arrived.
    // Only allow a late start for this synthetic snapshot for one minute.
    if (Date.now() - row.created > 60_000) {
      setResponseStatus(event, 409);
      return { id: row.id, status: "reconcile" };
    }
    const receipt = await jobs().runs.create("price-audit", {
      input: JSON.parse(row.snapshot),
      idempotencyKey: row.ticket,
    }).catch(() => null);
    if (receipt?.job !== "price-audit" || typeof receipt.id !== "string" || !receipt.id) {
      setResponseStatus(event, 503);
      return { id: row.id, status: "unconfirmed" };
    }
    // Commit the provider ID before returning 202. Never replace a conflicting ID.
    const saved = store(db => db.prepare(
      "UPDATE audits SET receipt = ? WHERE owner = ? AND id = ? AND (receipt IS NULL OR receipt = ?)",
    ).run(receipt.id, session, row.id, receipt.id));
    if (saved.changes !== 1) throw createError({ statusCode: 409 });
  }
  setResponseStatus(event, 202);
  return { id: row.id };
});
