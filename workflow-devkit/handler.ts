import { randomUUID } from "node:crypto";
import { getRun, start } from "workflow/api";
import { inventory } from "./inventory";
import { find, withStore } from "./store";

// A server handler supplies owner from its session, never the request body.
// request identifies one deliberate action and survives a lost HTTP response.
export async function submit(owner: string, request: string, stock: number) {
  if (!owner || !request || !Number.isInteger(stock) || stock < 0 || stock > 10_000) {
    return new Response(null, { status: 400 });
  }
  const ticket = randomUUID();
  const inserted = withStore(db => db.prepare(
    `INSERT INTO requests (owner, request, stock, ticket, created)
     VALUES (?, ?, ?, ?, ?) ON CONFLICT(owner, request) DO NOTHING`
  ).run(owner, request, stock, ticket, Date.now()).changes);
  if (!inserted) {
    const saved = find(owner, request);
    if (saved?.stock !== stock) return new Response(null, { status: 409 });
    if (!saved.workflow) return Response.json({ state: "start_unconfirmed" }, { status: 503 });
  } else {
    // If start loses its acknowledgement, the first step also saves this ID.
    const run = await start(inventory, [ticket]).catch(() => null);
    if (!run) return Response.json({ state: "start_unconfirmed" }, { status: 503 });
    withStore(db => db.prepare("UPDATE requests SET workflow = ? WHERE ticket = ?")
      .run(run.runId, ticket));
  }
  return Response.json({ request }, { status: 202 });
}

export async function status(owner: string, request: string) {
  const row = find(owner, request);
  if (!row) return new Response(null, { status: 404 });
  if (!row.workflow) return Response.json({ state: "start_unconfirmed" });
  const run = getRun<typeof inventory>(row.workflow);
  const state = await run.status;
  return Response.json({
    state,
    receipt: row.receipt,
    ...(state === "completed" ? { result: await run.returnValue } : {}),
  });
}
